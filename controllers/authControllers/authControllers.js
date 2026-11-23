import Otp from "../../models/authModels/otp.js";
import User from "../../models/authModels/User.js";
import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";
import sendOtpEmail from "../../services/otpService.js";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "../../services/mongoIdValidation.js";
import UserLoginLog from "../../models/authModels/UserLoginLog.js";
import Subject from "../../models/classModel/subjectModel.js";

import crypto from "crypto";
import redisClient from "../../services/redisClient.js";
import convertJSONToCSV from "../../services/jsonToCsv.js";
import {
  sendEmailSignup,
  sendEmailSendotp,
  sendEmailResetpassword,
} from "../../utils/sendEmail.js";

import { saveOtp, getOtp, deleteOtp } from "../../utils/otpStore.js";
import mongoose from "mongoose";

/* -------------------------------------------------------------------------- */
/*                           USER CREATION                                    */
/* -------------------------------------------------------------------------- */

const createUser = async (req, res) => {
  const {
    name,
    email,
    password,
    mobile,
    role,
    limitType,
    permissions,
    subjectCode,
    maxBooklets,
    fingerprintTemplate,
    evaluators,
  } = req.body;

  if (!name || !email || !mobile || !role || !permissions) {
    return res.status(400).json({ message: "All fields are not here" });
  }

  if (role === "evaluator") {
    if (!subjectCode || !maxBooklets || !limitType) {
      return res.status(400).json({
        message:
          "Subject code, max booklets and limit type are required for evaluator role",
      });
    }
  }

  // At least one auth method required
  if (
    (!password || password.trim() === "") &&
    (!fingerprintTemplate || fingerprintTemplate.trim() === "")
  ) {
    return res.status(400).json({
      message: "Either password or fingerprint is required",
    });
  }

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    return res.status(409).json({ message: "User already exists" });
  }

  if (role === "evaluator") {
    if (!subjectCode || !maxBooklets) {
      return res.status(400).json({
        message:
          "Subject code and max booklets are required for evaluator role",
      });
    }
  }

  if (role === "reviewer") {
    if (evaluators && evaluators.length > 3) {
      return res.status(400).json({
        message: "A deputy head can have maximum 3 evaluators",
      });
    }

    if (evaluators) {
      for (let id of evaluators) {
        if (!isValidObjectId(id)) {
          return res.status(400).json({
            message: "Invalid evaluator ID",
          });
        }
      }
    }
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    let hashedPassword = null;

    if (password && password.trim() !== "") {
      hashedPassword = await bcrypt.hash(password, 10);

      // await sendEmailSignup(
      //   email,
      //   `The password you created for the Onscreen Marking site is "${password}". Please keep it confidential.`,
      // );
    }

    // ✅ Create user
    const newUser = new User({
      name,
      email,
      password: hashedPassword || null,
      mobile,
      role,
      limitType: role === "evaluator" ? limitType : "",
      permissions,
      subjectCode,
      maxBooklets,
      fingerprint:
        fingerprintTemplate && fingerprintTemplate.trim() !== ""
          ? fingerprintTemplate
          : null,
      evaluators: role === "reviewer" ? evaluators : [],
    });

    await newUser.save({ session });

    /* ------------------------------------------------------------------ */
    /* 🔥 CORE LOGIC: SET deputyHead IN evaluators                        */
    /* ------------------------------------------------------------------ */

    if (role === "reviewer" && evaluators?.length) {
      await User.updateMany(
        { _id: { $in: evaluators } },
        {
          $set: { deputyHead: newUser._id },
        },
        { session },
      );

      console.log("🔥 Evaluators linked to Deputy Head");
    }

    /* ------------------------------------------------------------------ */

    await session.commitTransaction();

    res.status(201).json({
      message: "User created successfully",
      user: newUser,
    });
  } catch (error) {
    await session.abortTransaction();
    console.error("Error during user creation:", error);

    res.status(500).json({
      message: "Failed to create user",
      error: error.message,
    });
  } finally {
    session.endSession();
  }
};
/* -------------------------------------------------------------------------- */
/*                           USER LOGIN                                       */
/* -------------------------------------------------------------------------- */

// const userLogin = async (req, res) => {
//   const { email, password, type } = req.body;

//   if (!email) {
//     return res.status(400).json({ message: "Email is required" });
//   }

//   if (!password) {
//     return res.status(400).json({ message: "Password is required" });
//   }

//   try {
//     if (password && type === "password") {
//       const user = await User.findOne({ email });

//       if (!user) {
//         return res
//           .status(401)
//           .json({ message: "User not found. Please sign up first." });
//       }

//       const isPasswordValid = await bcrypt.compare(password, user.password);

//       if (!isPasswordValid) {
//         return res.status(401).json({ message: "Invalid email or password" });
//       }

//       const token = jwt.sign(
//         { userId: user._id, email: user.email, role: user.role },
//         process.env.JWT_SECRET,
//         { expiresIn: "72h" }
//       );

//       res
//         .status(200)
//         .json({ message: "Login successful", token: token, userId: user._id });
//     } else if (type === "otp") {
//       const user = await User.findOne({ email });

//       if (!user) {
//         return res
//           .status(404)
//           .json({ message: "User not found. Please sign up first." });
//       }

//       const otpCode = Math.floor(100000 + Math.random() * 900000).toString();

//       await sendOtpEmail(email, otpCode);

//       await Otp.create({
//         user: user._id,
//         otp: otpCode,
//         expiresAt: Date.now() + 10 * 60 * 1000,
//         otpAttempts: 0,
//       });

//       res
//         .status(200)
//         .json({ message: "OTP sent to your email.", userId: user._id });
//     }
//   } catch (error) {
//     console.error("Error during login:", error);
//     res
//       .status(500)
//       .json({ message: "Internal server error", error: error.message });
//   }
// };

const compareFingerprints = (fp1, fp2) => {
  try {
    if (!fp1 || !fp2) return 0;

    const buf1 = Buffer.from(fp1, "base64");
    const buf2 = Buffer.from(fp2, "base64");

    const minLength = Math.min(buf1.length, buf2.length);
    const maxLength = Math.max(buf1.length, buf2.length);

    if (minLength === 0) return 0;

    let matchCount = 0;

    for (let i = 0; i < minLength; i++) {
      if (buf1[i] === buf2[i]) {
        matchCount++;
      }
    }

    return (matchCount / maxLength) * 100;
  } catch (err) {
    console.error("Fingerprint compare error:", err);
    return 0;
  }
};

const userLogin = async (req, res) => {
  const { email, password, type, fingerprintTemplate } = req.body;

  if (!email) {
    return res.status(400).json({ message: "Email is required" });
  }

  if (
    (type === "password" && !password) ||
    (type === "fingerprint" && !fingerprintTemplate)
  ) {
    return res.status(400).json({
      message:
        type === "password"
          ? "Password is required"
          : "Fingerprint is required",
    });
  }

  try {
    if (password && type === "password") {
      const user = await User.findOne({ email });

      console.log("========== LOGIN ==========");
      console.log("Attempts :", user.loginAttempts);
      console.log("LockUntil:", user.lockUntil);
      console.log("Now      :", new Date());
      console.log("Locked   :", user.lockUntil && user.lockUntil > new Date());

      if (!user) {
        return res
          .status(401)
          .json({ message: "User not found. Please sign up first." });
      }

      // 🔒 CHECK IF ACCOUNT IS LOCKED
      if (user.lockUntil && user.lockUntil > Date.now()) {
        const remainingTime = Math.ceil((user.lockUntil - Date.now()) / 60000);
        console.log("ACCOUNT IS LOCKED");
        return res.status(403).json({
          message: `Account locked. Try again after ${remainingTime} minute(s).`,
        });
      }

      const isPasswordValid = await bcrypt.compare(password, user.password);

      if (!isPasswordValid) {
        user.loginAttempts += 1;

        // 🚨 IF 3 WRONG ATTEMPTS → LOCK FOR 1 MINUTES
        if (user.loginAttempts >= 3) {
          user.lockUntil = Date.now() + 2 * 60 * 1000; // 2 minutes
          // user.lockUntil = Date.now() + 5 * 1000; // 5 Seconds
          await user.save();

          const check = await User.findById(user._id);

          console.log("Saved User");
          console.log(check.loginAttempts);
          console.log(check.lockUntil);

          return res.status(403).json({
            message:
              "Account locked for 1 minutes due to multiple failed attempts.",
          });
        }

        await user.save();

        return res.status(401).json({
          message: `Invalid email or password. ${3 - user.loginAttempts} attempt(s) remaining.`,
        });
      }

      // ✅ PASSWORD CORRECT → RESET ATTEMPTS
      user.loginAttempts = 0;
      user.lockUntil = undefined;
      await user.save();

      // Check if auto-logout is enabled for this login
      const enableAutoLogout =
        req.body.enableAutoLogout === true ||
        req.body.enableAutoLogout === "true";
      const tokenExpiry = enableAutoLogout ? "5m" : "72h";

      // 🔐 create unique session id (per device login)
      const sessionId = crypto.randomUUID();

      const token = jwt.sign(
        { userId: user._id, email: user.email, role: user.role, sessionId },
        process.env.JWT_SECRET,
        { expiresIn: tokenExpiry },
      );

      // 🔒 FORCE LOGOUT ANY EXISTING ACTIVE SESSION (SERVER SIDE)
      await UserLoginLog.updateMany(
        {
          userId: user._id,
          status: 1,
        },
        {
          $set: {
            status: 0,
            logoutAt: new Date(),
            logoutReason: "Logged in from another device",
          },
        },
      );

      //Tracking User Login Logs
      await UserLoginLog.create({
        userId: user._id,
        sessionId,
        loginAt: new Date(),
        status: 1,
        ip: req.ip,
        userAgent: req.headers["user-agent"],
      });

      await redisClient.set(`user:session:${user._id}`, sessionId);

      const response = {
        message: "Login successful",
        token: token,
        userId: user._id,
        autoLogoutEnabled: enableAutoLogout,
      };

      if (enableAutoLogout) {
        // Create session in Redis with 5 minute expiry
        await redisClient.setEx(
          `session:${user._id}`,
          300,
          JSON.stringify({
            userId: user._id,
            lastActivity: Date.now(),
          }),
        );
      }

      // 🔥 MARK USER ONLINE
      await redisClient.setEx(
        `online:user:${user._id}`,
        600,
        JSON.stringify({
          userId: user._id,
          lastSeen: Date.now(),
        }),
      );
      await redisClient.sAdd("online:users", String(user._id));

      res.status(200).json(response);
    } else if (type === "otp") {
      const user = await User.findOne({ email });

      if (!user) {
        return res
          .status(404)
          .json({ message: "User not found. Please sign up first." });
      }

      const otpCode = Math.floor(100000 + Math.random() * 900000).toString();

      await sendOtpEmail(email, otpCode);

      await Otp.create({
        user: user._id,
        otp: otpCode,
        expiresAt: Date.now() + 10 * 60 * 1000,
        otpAttempts: 0,
      });

      // 🔥 MARK USER ONLINE
      await redisClient.setEx(
        `online:user:${user._id}`,
        600,
        JSON.stringify({
          userId: user._id,
          lastSeen: Date.now(),
        }),
      );
      await redisClient.sAdd("online:users", String(user._id));

      res
        .status(200)
        .json({ message: "OTP sent to your email.", userId: user._id });
    }

    // -------------------------------------Fingerprint Login Functionality----------------------------------
    else if (type === "fingerprint") {
      const { fingerprintTemplate } = req.body;

      if (!fingerprintTemplate) {
        return res.status(400).json({
          message: "Fingerprint is required",
        });
      }

      const user = await User.findOne({ email });

      if (!user || !user.fingerprint) {
        return res.status(404).json({
          message: "User or fingerprint not found",
        });
      }

      // 🔒 CHECK IF ACCOUNT IS LOCKED
      if (user.lockUntil && user.lockUntil > Date.now()) {
        const remainingTime = Math.ceil((user.lockUntil - Date.now()) / 60000);
        return res.status(403).json({
          message: `Account locked. Try again after ${remainingTime} minute(s).`,
        });
      }

      /* ------------------------------------------------------------------ */
      /* ⚠️ TEMP MATCH (REPLACE LATER WITH SDK MATCH)                        */
      /* ------------------------------------------------------------------ */

      const similarity = compareFingerprints(
        user.fingerprint,
        fingerprintTemplate,
      );

      console.log("Fingerprint similarity:", similarity);

      const THRESHOLD = 20;

      if (similarity < THRESHOLD) {
        user.loginAttempts += 1;

        if (user.loginAttempts >= 3) {
          user.lockUntil = Date.now() + 5 * 1000;
          await user.save();

          return res.status(403).json({
            message: "Account locked due to fingerprint mismatch.",
          });
        }

        await user.save();

        return res.status(401).json({
          message: `Fingerprint mismatch (${similarity.toFixed(2)}%). ${
            3 - user.loginAttempts
          } attempt(s) remaining.`,
        });
      }

      /* ------------------------------------------------------------------ */
      /* ✅ SUCCESS LOGIN                                                    */
      /* ------------------------------------------------------------------ */

      user.loginAttempts = 0;
      user.lockUntil = undefined;
      await user.save();

      const enableAutoLogout =
        req.body.enableAutoLogout === true ||
        req.body.enableAutoLogout === "true";

      const tokenExpiry = enableAutoLogout ? "5m" : "72h";

      const sessionId = crypto.randomUUID();

      const token = jwt.sign(
        { userId: user._id, email: user.email, role: user.role, sessionId },
        process.env.JWT_SECRET,
        { expiresIn: tokenExpiry },
      );

      // 🔒 FORCE LOGOUT OLD SESSION
      await UserLoginLog.updateMany(
        { userId: user._id, status: 1 },
        {
          $set: {
            status: 0,
            logoutAt: new Date(),
            logoutReason: "Logged in from another device",
          },
        },
      );

      // 📝 LOGIN LOG
      await UserLoginLog.create({
        userId: user._id,
        sessionId,
        loginAt: new Date(),
        status: 1,
        ip: req.ip,
        userAgent: req.headers["user-agent"],
      });

      await redisClient.set(`user:session:${user._id}`, sessionId);

      if (enableAutoLogout) {
        await redisClient.setEx(
          `session:${user._id}`,
          300,
          JSON.stringify({
            userId: user._id,
            lastActivity: Date.now(),
          }),
        );
      }

      // 🔥 MARK ONLINE
      await redisClient.setEx(
        `online:user:${user._id}`,
        600,
        JSON.stringify({
          userId: user._id,
          lastSeen: Date.now(),
        }),
      );
      await redisClient.sAdd("online:users", String(user._id));

      return res.status(200).json({
        message: "Login successful (fingerprint)",
        token,
        userId: user._id,
        autoLogoutEnabled: enableAutoLogout,
      });
    }
  } catch (error) {
    console.error("Error during login:", error);
    res
      .status(500)
      .json({ message: "Internal server error", error: error.message });
  }
};

const uploadUserImage = async (req, res) => {
  try {
    const { image, userId } = req.body;

    // console.log("Image Of the user is this -:", image)
    console.log("UserId of the Clicked image is this -:", userId);

    // ✅ Validation
    if (!image || !userId) {
      return res.status(400).json({
        message: "Image and userId are required",
      });
    }

    // ✅ Extract base64
    const base64Data = image.replace(/^data:image\/\w+;base64,/, "");

    // ✅ Folder path
    const uploadDir = path.join(process.cwd(), "uploads", "user_image");

    // ✅ Create folder if not exists
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    // ✅ Unique filename
    const fileName = `user_${userId}_${Date.now()}.jpg`;

    const filePath = path.join(uploadDir, fileName);

    // ✅ Save image
    fs.writeFileSync(filePath, base64Data, "base64");

    return res.status(200).json({
      message: "Image saved successfully",
      fileName,
    });
  } catch (error) {
    console.error("Image upload error:", error);
    res.status(500).json({
      message: "Upload failed",
    });
  }
};

/* -------------------------------------------------------------------------- */
/*                           OTP VERIFICATION                                 */
/* -------------------------------------------------------------------------- */

// const verifyOtp = async (req, res) => {
//   const { userId, otp } = req.body;

//   if (!userId || !otp) {
//     return res.status(400).json({ message: "User ID and OTP are required" });
//   }

//   try {
//     if (!isValidObjectId(userId)) {
//       return res.status(400).json({ message: "Invalid user ID." });
//     }

//     const otpRecord = await Otp.findOne({ user: userId, otp });

//     if (!otpRecord) {
//       // Validate user ID
//       return res.status(400).json({ message: "Invalid OTP" });
//     }

//     if (otpRecord.expiresAt < Date.now()) {
//       await Otp.deleteOne({ user: userId, otp });
//       // Find OTP record for the user
//       await User.deleteOne({ _id: userId });
//       return res
//         .status(400)
//         .json({ message: "OTP has expired. User account deleted." });
//     }

//     if (otpRecord.attempts >= 3) {
//       await Otp.deleteOne({ user: userId, otp });
//       // Check if OTP has expired
//       await User.deleteOne({ _id: userId });
//       return res
//         .status(400)
//         .json({ message: "Maximum attempts exceeded. User account deleted." });
//     }

//     if (otpRecord.otp === otp) {
//       await Otp.deleteOne({ user: userId, otp });
//       // Check if maximum attempts have been exceeded
//       const user = await User.findById(userId);
//       const token = jwt.sign(
//         { userId: user._id, email: user.email, role: user.role },
//         // Validate OTP
//         process.env.JWT_SECRET,
//         { expiresIn: "24h" }
//       );

//       res
//         .status(200)
//         .json({ message: "OTP verified successfully", token, user: user._id });
//     } else {
//       otpRecord.attempts += 1;
//       await otpRecord.save();
//       res.status(400).json({ message: "Invalid OTP" });
//       // Increment attempts if OTP is invalid
//     }
//   } catch (error) {
//     console.error("Error during OTP verification:", error);
//     res
//       .status(500)
//       .json({ message: "Failed to verify OTP", error: error.message });
//   }
// };

/* -------------------------------------------------------------------------- */
/*                           FORGOT PASSWORD                                  */
/* -------------------------------------------------------------------------- */

// const forgotPassword = async (req, res) => {
//   const { userId, newPassword } = req.body;

//   try {
//     if (!isValidObjectId(userId)) {
//       return res.status(400).json({ message: "Invalid user ID." });
//     }

//     const user = await User.findById(userId);
//     if (!user) {
//       return res.status(404).json({ message: "User not found" });
//     }

//     const salt = await bcrypt.genSalt(10);
//     const hashedPassword = await bcrypt.hash(newPassword, salt);
//     user.password = hashedPassword;
//     await user.save();
//     res.status(200).json({ message: "Password reset successful" });
//   } catch (error) {
//     console.error("Error during password reset:", error);
//     res
//       .status(500)
//       .json({ message: "Failed to reset password", error: error.message });
//   }
// };

/* -------------------------------------------------------------------------- */
/*                           REMOVE USER BY ID                                */
/* -------------------------------------------------------------------------- */

const removeUser = async (req, res) => {
  const { id } = req.params;

  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid user ID." });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    await User.deleteOne({ _id: id });
    res.status(200).json({ message: "User deleted successfully" });
  } catch (error) {
    console.error("Error during user deletion:", error);
    res
      .status(500)
      .json({ message: "Failed to delete user", error: error.message });
  }
};

/* -------------------------------------------------------------------------- */
/*                           GET USER DETAILS BY ID                           */
/* -------------------------------------------------------------------------- */

const getUserById = async (req, res) => {
  const { id } = req.params;
  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid user ID." });
    }

    const user = await User.findById(id);
    res.status(200).json(user);
  } catch (error) {
    console.error("Error fetching users:", error);
    res
      .status(500)
      .json({ message: "Failed to fetch users", error: error.message });
  }
};

/* -------------------------------------------------------------------------- */
/*                           GET ALL USERS                                    */
/* -------------------------------------------------------------------------- */

const getAllUsers = async (req, res) => {
  try {
    const users = await User.find().lean();

    const usersWithStatus = await Promise.all(
      users.map(async (user) => {
        const activeLog = await UserLoginLog.findOne({
          userId: user._id,
          status: 1,
        }).select("_id");

        return {
          ...user,
          status: activeLog ? 1 : 0,
        };
      }),
    );

    res.status(200).json(usersWithStatus);
  } catch (error) {
    console.error("Error fetching users:", error);
    res.status(500).json({
      message: "Failed to fetch users",
      error: error.message,
    });
  }
};

/* -------------------------------------------------------------------------- */
/*                           UPDATE USER DETAILS                              */
/* -------------------------------------------------------------------------- */

const updateUserDetails = async (req, res) => {
  const { id } = req.params;

  const {
    name,
    mobile,
    role,
    limitType,
    permissions,
    subjectCode,
    maxBooklets,
    changepassword,
    evaluators, // ✅ NEW (for reviewer)
    deputyHead, // ✅ NEW (for evaluator)
  } = req.body;

  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid user ID." });
    }

    if (!name || !mobile || !role || !permissions) {
      return res.status(400).json({
        message: "Name, mobile, role, and permissions are required",
      });
    }

    // ✅ Evaluator validation
    if (role === "evaluator") {
      if (!subjectCode || !maxBooklets || !limitType) {
        return res.status(400).json({
          message:
            "Subject code, max booklets and limit type are required for evaluator role",
        });
      }
    }

    // ✅ Evaluator validation
    // if (role === "evaluator") {
    //   if (!subjectCode || !maxBooklets) {
    //     return res.status(400).json({
    //       message:
    //         "Subject code and max booklets are required for evaluator role",
    //     });
    //   }
    // }

    // ✅ Reviewer validation
    if (role === "reviewer") {
      if (evaluators && evaluators.length > 3) {
        return res.status(400).json({
          message: "A deputy head can have maximum 3 evaluators",
        });
      }

      if (evaluators) {
        for (let ev of evaluators) {
          if (!isValidObjectId(ev)) {
            return res.status(400).json({
              message: "Invalid evaluator ID",
            });
          }
        }
      }
    }

    const updateData = {};

    // ✅ Basic fields
    if (name) updateData.name = name;
    if (mobile) updateData.mobile = mobile;
    if (role) updateData.role = role;
    if (role === "evaluator") {
      updateData.limitType = limitType;
    }
    if (permissions) updateData.permissions = permissions;
    if (subjectCode) updateData.subjectCode = subjectCode;
    if (maxBooklets) updateData.maxBooklets = maxBooklets;

    // ✅ Password optional
    if (changepassword && changepassword.trim() !== "") {
      const hashedPassword = await bcrypt.hash(changepassword, 10);
      updateData.password = hashedPassword;
    }

    // if (role !== "evaluator") {
    //   updateData.$unset = {
    //     limitType: "",
    //     maxBooklets: "",
    //     subjectCode: "",
    //     deputyHead: "",
    //   };
    // }

    // ✅ Reviewer → save evaluators
    if (role === "reviewer") {
      updateData.evaluators = evaluators || [];
    }

    // ✅ Evaluator → save deputy head
    if (role === "evaluator") {
      updateData.deputyHead = deputyHead || null;
    }

    // 🔁 GET OLD USER (IMPORTANT for relation cleanup)
    const oldUser = await User.findById(id);

    // 🔄 UPDATE USER
    const updatedUser = await User.findByIdAndUpdate(id, updateData, {
      new: true,
    });

    if (!updatedUser) {
      return res.status(404).json({ message: "User not found" });
    }

    /* ------------------------------------------------------------------ */
    /* 🔥 RELATION SYNC LOGIC (MOST IMPORTANT PART)                        */
    /* ------------------------------------------------------------------ */

    // ✅ CASE 1: Reviewer updated → update all evaluators
    if (role === "reviewer") {
      const newEvaluators = evaluators || [];
      const oldEvaluators = oldUser.evaluators || [];

      // ❌ Remove old mappings
      const removedEvaluators = oldEvaluators.filter(
        (ev) => !newEvaluators.includes(ev.toString()),
      );

      if (removedEvaluators.length) {
        await User.updateMany(
          { _id: { $in: removedEvaluators } },
          { $unset: { deputyHead: "" } },
        );
      }

      // ✅ Add new mappings
      if (newEvaluators.length) {
        await User.updateMany(
          { _id: { $in: newEvaluators } },
          { $set: { deputyHead: updatedUser._id } },
        );
      }
    }

    // ✅ CASE 2: Evaluator updated → update deputy head mapping
    if (role === "evaluator") {
      const oldDeputy = oldUser.deputyHead;

      // ❌ Remove from old deputy
      if (oldDeputy) {
        await User.findByIdAndUpdate(oldDeputy, {
          $pull: { evaluators: updatedUser._id },
        });
      }

      // ✅ Add to new deputy
      if (deputyHead) {
        await User.findByIdAndUpdate(deputyHead, {
          $addToSet: { evaluators: updatedUser._id },
        });
      }
    }

    /* ------------------------------------------------------------------ */

    // 📧 Send password mail
    // if (changepassword && changepassword.trim() !== "") {
    //   await sendEmail(updatedUser.email, changepassword);
    // }

    res.status(200).json({
      message: "User updated successfully",
      user: updatedUser,
    });
  } catch (error) {
    console.error("Error updating user details:", error);
    res.status(500).json({
      message: "Failed to update user details",
      error: error.message,
    });
  }
};

/* -------------------------------------------------------------------------- */
/*                           CREATE USERS BY CSV UPLOAD                       */
/* -------------------------------------------------------------------------- */
const createUsersByCsvFile = async (req, res) => {
  try {
    const users = req.body;

    if (!users || users.length === 0) {
      return res.status(400).json({
        message: "No users found in the file.",
      });
    }

    const rolePermissions = {
      evaluator: ["Evaluator Dashboard", "Assigned Tasks", "Profile"],
      principal: ["Principal Dashboard", "Statistics", "Profile"],
      reviewer: ["Deputy Head Dashboard", "Reviewer Tasks", "Profile"],
      headevaluator: [
        "Head Evaluator Dashboard",
        "Head Evaluator Tasks",
        "Profile",
      ],
      qualitycheck: [
        "Quality Check Dashboard",
        "Quality Check Tasks",
        "Profile",
      ],
      modulater: [
        "Scanner Dashboard",
        "Scanner Tasks",
        "Profile",
        "Scanner",
        "Scanning Job",
        "Scanner folder",
        "Process ScanBooklets",
      ],
    };

    let successCount = 0;
    let failedUsers = [];

    for (const user of users) {
      const {
        name,
        email,
        password,
        mobile,
        role,
        subjectCode,
        maxBooklets,
        ...otherFields
      } = user;

      // Normalize values
      const normalizedName = name?.toString().trim();
      const normalizedEmail = email?.toString().trim().toLowerCase();
      const normalizedPassword = password?.toString().trim();
      const normalizedMobile = mobile?.toString().trim();

      // VERY IMPORTANT
      const normalizedRole = role?.toString().trim().toLowerCase();

      const normalizedSubjectCode = subjectCode?.toString().trim();

      const normalizedMaxBooklets =
        maxBooklets !== undefined && maxBooklets !== null && maxBooklets !== ""
          ? Number(maxBooklets)
          : undefined;

      // Required field validation
      if (
        !normalizedName ||
        !normalizedEmail ||
        !normalizedPassword ||
        !normalizedMobile ||
        !normalizedRole
      ) {
        failedUsers.push({
          email: normalizedEmail,
          reason: "Missing required fields",
        });
        continue;
      }

      // Duplicate email check
      const existingUser = await User.findOne({
        email: normalizedEmail,
      });

      if (existingUser) {
        failedUsers.push({
          email: normalizedEmail,
          reason: "Email already exists",
        });
        continue;
      }

      let userSubjectCodes = [];

      // Evaluator validation
      if (normalizedRole === "evaluator") {
        if (!normalizedSubjectCode || !Number.isFinite(normalizedMaxBooklets)) {
          failedUsers.push({
            email: normalizedEmail,
            reason:
              "Subject code and max booklets are required for evaluator role",
          });
          continue;
        }

        // Find subject by code (D1, S1, etc.)
        const subject = await Subject.findOne({
          code: normalizedSubjectCode,
        });

        if (!subject) {
          failedUsers.push({
            email: normalizedEmail,
            reason: `Subject with code '${normalizedSubjectCode}' not found`,
          });
          continue;
        }

        // Store Subject _id
        userSubjectCodes = [subject._id];
      }

      // Assign permissions from role
      const permissions = rolePermissions[normalizedRole] || [];

      // Hash password
      const hashedPassword = await bcrypt.hash(normalizedPassword, 10);

      const newUser = new User({
        name: normalizedName,
        email: normalizedEmail,
        password: hashedPassword,
        mobile: normalizedMobile,
        role: normalizedRole,
        subjectCode: userSubjectCodes,
        maxBooklets:
          normalizedRole === "evaluator" ? normalizedMaxBooklets : undefined,
        limitType: normalizedRole === "evaluator" ? "total" : undefined,
        permissions,
        ...otherFields,
      });

      try {
        await newUser.save();
        successCount++;
      } catch (saveError) {
        console.error(`Failed to save ${normalizedEmail}:`, saveError);

        failedUsers.push({
          email: normalizedEmail,
          reason: saveError.message,
        });
      }
    }

    if (failedUsers.length > 0) {
      return res.status(207).json({
        message: "Some users were not created successfully",
        successCount,
        failedUsers,
      });
    }

    return res.status(200).json({
      message: "All users created successfully",
      successCount,
    });
  } catch (error) {
    console.error("Error creating users:", error);

    return res.status(500).json({
      message: "Failed to create users",
      error: error.message,
    });
  }
};

const OTP_TTL = 5 * 60 * 1000; // 5 minutes

const otpSend = async (req, res) => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ email });
    console.log("User is:", user);
    if (!user) {
      // security-friendly response (optional)
      return res.json({ message: "USER DOESN'T EXIST", status: false });
    }

    const otp = Math.floor(100000 + Math.random() * 900000);

    const hashedOtp = crypto
      .createHash("sha256")
      .update(String(otp))
      .digest("hex");

    // user.resetOtp = hashedOtp;
    // user.resetOtpExpires = Date.now() + 5 * 60 * 1000;
    // await user.save();

    saveOtp(email, hashedOtp, OTP_TTL);

    // await sendEmailSendotp(
    //   email,
    //   `Your OTP is ${otp}. It will expire in 5 minutes.`,
    // );

    res.json({ message: "OTP sent successfully", status: true });
  } catch (error) {
    console.error("OTP Send Error:", error.message);
    res.status(500).json({ message: "Failed to send OTP" });
  }
};

const otpVerify = async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ message: "Email and OTP are required" });
    }

    const storedOtp = getOtp(email);

    // OTP not found or expired
    if (!storedOtp) {
      return res.status(400).json({ message: "OTP expired or invalid" });
    }

    // Check expiry
    if (storedOtp.expiresAt < Date.now()) {
      deleteOtp(email);
      return res.status(400).json({ message: "OTP expired" });
    }

    // Hash received OTP
    const otpHash = crypto
      .createHash("sha256")
      .update(String(otp))
      .digest("hex");

    // Compare hashes
    if (otpHash !== storedOtp.otpHash) {
      return res.status(400).json({ message: "Invalid OTP" });
    }

    // OTP verified → delete immediately
    deleteOtp(email);

    res.json({ message: "OTP verified successfully" });
  } catch (error) {
    console.error("Verify OTP Error:", error.message);
    res.status(500).json({ message: "OTP verification failed" });
  }
};

const passwordReset = async (req, res) => {
  try {
    const { email, password, confirmPassword } = req.body;

    if (!email || !password || !confirmPassword) {
      return res.status(400).json({ message: "All fields are required" });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ message: "Passwords do not match" });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);
    await user.save();
    console.log("user is saved");

    // await sendEmailResetpassword(
    //   email,
    //   `Your reset password for onscrreen-marking site is ${password}.`,
    // );

    // 🔐 close the door

    res.json({ message: "Password reset successfully" });
  } catch (error) {
    console.error("Reset Password Error:", error.message);
    res.status(500).json({ message: "Password reset failed" });
  }
};

/* -------------------------------------------------------------------------- */
/*                           AUTO LOGOUT MIDDLEWARE                           */
/* -------------------------------------------------------------------------- */

const checkIdleTimeout = async (req, res, next) => {
  const token = req?.headers?.authorization?.split(" ")[1];

  if (!token) {
    return res.status(401).json({ message: "No token provided" });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.userId;

    // Check if session exists in Redis
    const session = await redisClient.get(`session:${userId}`);

    if (!session) {
      return res.status(401).json({
        message: "Session expired due to 5 minute inactivity",
        autoLogout: true,
      });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Update session activity - extend for another 5 minutes
    // // 300 seconds = 5 minutes
    await redisClient.setEx(
      `session:${userId}`,
      300,
      JSON.stringify({
        userId: userId,
        lastActivity: Date.now(),
      }),
    );

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      message: "Invalid token",
      autoLogout: true,
    });
  }
};

/* -------------------------------------------------------------------------- */
/*                         LOGOUT BROWSER/TAB CLOSED USER                     */
/* -------------------------------------------------------------------------- */

const autoLogout = async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) return res.status(200).json({ autoLogout: true });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const userId = decoded.userId;
    const sessionId = decoded.sessionId;

    // 🔥 Update DB immediately
    await UserLoginLog.updateMany(
      {
        userId,
        sessionId,
        status: 1,
      },
      {
        status: 0,
        logoutAt: new Date(),
        logoutReason: "Browser closed",
      },
    );

    // Cleanup Redis
    await redisClient.del(`online:user:${userId}`);
    await redisClient.sRem("online:users", String(userId));

    return res.status(204).end();
  } catch (err) {
    // Never block tab close
    return res.status(204).end();
  }
};

/* -------------------------------------------------------------------------- */
/*                           REMOVE OFFLINE USERS                             */
/* -------------------------------------------------------------------------- */

const getOnlineUsers = async (req, res) => {
  try {
    const userIds = await redisClient.sMembers("online:users");

    const onlineUsers = [];

    for (const userId of userIds) {
      // 🔐 STEP 1: CHECK DB SOURCE OF TRUTH
      const log = await UserLoginLog.findOne({
        userId,
        status: 1,
      });

      // ❌ If DB says user is offline → clean Redis
      if (!log) {
        await redisClient.sRem("online:users", userId);
        await redisClient.del(`online:user:${userId}`);
        continue; // ⛔ skip this user
      }

      const isAlive = await redisClient.ttl(`online:user:${userId}`);

      if (isAlive > 0) {
        const user = await User.findById(userId).select("_id name email role");
        if (user) {
          onlineUsers.push({
            ...user.toObject(),
            status: 1,
          });
        }
      } else {
        // 🔥 TTL expired → browser/tab/system closed
        await UserLoginLog.updateMany(
          {
            userId,
            status: 1,
          },
          {
            status: 0,
            logoutAt: new Date(),
            logoutReason: "Session timeout / browser closed",
          },
        );

        // 2️⃣ Cleanup Redis
        await redisClient.sRem("online:users", userId);
        await redisClient.del(`online:user:${userId}`);
      }
    }

    res.status(200).json({
      count: onlineUsers.length,
      users: onlineUsers,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch online users" });
  }
};

/* -------------------------------------------------------------------------- */
/*                           USER LOGIN LOGS TO CSV                            /
/* -------------------------------------------------------------------------- */

const downloadUserLogsCsv = async (req, res) => {
  try {
    const logs = await UserLoginLog.find()
      .populate("userId", "name email role")
      .sort({ loginAt: -1 })
      .lean();

    if (!logs || logs.length === 0) {
      return res.status(404).json({ message: "No logs found" });
    }

    const formatToIST = (date) => {
      if (!date) return "";
      return new Date(date).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      });
    };

    const formattedLogs = logs.map((log) => ({
      Name: log.userId?.name || "",
      Email: log.userId?.email || "",
      Role: log.userId?.role || "",
      SessionId: log.sessionId,
      LoginAt: formatToIST(log.loginAt),
      LogoutAt: formatToIST(log.logoutAt),
      LogoutReason: log.logoutReason || "",
      IP: log.ip || "",
      UserAgent: log.userAgent || "",
    }));

    const csv = convertJSONToCSV(formattedLogs);

    if (!csv) {
      return res.status(500).json({ message: "CSV conversion failed" });
    }

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="user-login-logs.csv"',
    );

    res.status(200).send(csv);
  } catch (error) {
    console.error("Download CSV Error:", error);
    res.status(500).json({ message: "Failed to download user logs" });
  }
};

/* -------------------------------------------------------------------------- */
/*                           USER LOGOUT                             */
/* -------------------------------------------------------------------------- */

const userLogout = async (req, res) => {
  try {
    const userId = req.user._id;
    const sessionId = req.user.sessionId;

    // Mark logout in DB
    await UserLoginLog.findOneAndUpdate(
      {
        userId,
        sessionId,
        logoutAt: null,
      },
      {
        logoutAt: new Date(),
        logoutReason: "Manual logout",
        status: 0,
      },
    );

    // Remove redis session (single-device)
    await redisClient.del(`user:session:${userId}`);

    // Remove online status
    await redisClient.del(`online:user:${userId}`);
    await redisClient.sRem("online:users", String(userId));

    res.status(200).json({ message: "Logged out successfully" });
  } catch (error) {
    res.status(500).json({ message: "Logout failed" });
  }
};

export {
  createUser,
  userLogin,
  uploadUserImage,
  userLogout,
  autoLogout,
  // verifyOtp,
  // forgotPassword,
  removeUser,
  getOnlineUsers,
  getUserById,
  getAllUsers,
  updateUserDetails,
  otpSend,
  otpVerify,
  passwordReset,
  createUsersByCsvFile,
  checkIdleTimeout,
  downloadUserLogsCsv,
};
