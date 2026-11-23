import fs from "fs";
import path from "path";
import { readFile } from "fs/promises";
import { fileURLToPath } from "url";
import Task from "../../models/taskModels/taskModel.js";
import { io } from "../../server.js";
import { isValidObjectId } from "../../services/mongoIdValidation.js";
import User from "../../models/authModels/User.js";
import SubjectSchemaRelation from "../../models/subjectSchemaRelationModel/subjectSchemaRelationModel.js";
import BookletReassignment from "../../models/taskModels/bookletReassignmentModel.js";
import AnswerPdf from "../../models/EvaluationModels/studentAnswerPdf.js";
import Schema from "../../models/schemeModel/schema.js";
import sharp from "sharp";

import QABookletTask from "../../models/taskModels/QABookletTask.js";
import QABookletAnswerPdf from "../../models/EvaluationModels/QABookletAnswerPdf.js";
import QABookletAnswerPdfImage from "../../models/EvaluationModels/QABookletAnswerPdfImage.js";
import QAPageResult from "../../models/EvaluationModels/QAPageResult.js";
import QABookletSubmission from "../../models/EvaluationModels/QABookletSubmission.js";
import BookletTask from "../../models/taskModels/bookletTaskModel.js";
import BookletAnswerPdf from "../../models/EvaluationModels/bookletAnswerPdfModel.js";
import BookletAnswerPdfImage from "../../models/EvaluationModels/bookletAnswerPdfImageModel.js";
import BookletMarks from "../../models/EvaluationModels/bookletMarksModel.js";
import BookletIcon from "../../models/EvaluationModels/bookletIconModel.js";
import RejectBooklet from "../../models/RejectBookletModel/RejectBookletModel.js";

import QuestionDefinition from "../../models/schemeModel/questionDefinitionSchema.js";
import mongoose from "mongoose";
import extractImagesFromPdf from "./extractImagesFromPDF.js";
import AnswerPdfImage from "../../models/EvaluationModels/answerPdfImageModel.js";
import Marks from "../../models/EvaluationModels/marksModel.js";
import { __dirname } from "../../server.js";
import Subject from "../../models/classModel/subjectModel.js";
import SubjectFolderModel from "../../models/StudentModels/subjectFolderModel.js";
import Icon from "../../models/EvaluationModels/iconModel.js";
import { subjectsWithTasks } from "../classControllers/subjectControllers.js";
import ReviewerTask from "../../models/taskModels/reviewerTaskModel.js";

import ScannerTask from "../../models/taskModels/scannerTaskModel.js";
import CourseSchemaRelation from "../../models/subjectSchemaRelationModel/subjectSchemaRelationModel.js";
import pLimit from "p-limit";

// import { ConversationsMessageFile } from "sib-api-v3-sdk";
const extractQuestionImages = async (
  coordinates,
  pageImages,
  pageImagesFolder,
  outputFolder,
) => {
  console.log(
    "Starting question image extraction — total pages in DB:",
    pageImages.length,
  );

  if (pageImages.length === 0) {
    console.warn("No pages received → extraction will be empty");
    return [];
  }

  if (!fs.existsSync(outputFolder)) {
    fs.mkdirSync(outputFolder, { recursive: true });
  }

  const results = [];

  const findRecordByPage = (pageNum) =>
    pageImages.find((r) => Number(r.page) === Number(pageNum));

  // ── WHOLE PAGES ──────────────────────────────────────────────
  if (Array.isArray(coordinates.wholePages)) {
    for (const pageNum of coordinates.wholePages) {
      const pageRecord = findRecordByPage(pageNum);
      if (!pageRecord?.name) continue;

      const source = path.join(pageImagesFolder, pageRecord.name);
      if (!fs.existsSync(source)) continue;

      const targetName = `image_${pageNum}.png`;
      const targetPath = path.join(outputFolder, targetName);
      const tempPath = path.join(outputFolder, `.__tmp_${pageNum}.png`);

      try {
        await sharp(source).toFile(tempPath);
        fs.renameSync(tempPath, targetPath); // 🔒 atomic replace

        results.push({
          type: "whole",
          page: pageNum,
          image: targetName,
          originalImage: pageRecord.name,
        });

        console.log(`Whole page ${pageNum} written safely`);
      } catch (err) {
        console.error(`Whole page ${pageNum} failed:`, err.message);
      }
    }
  }

  // ── PARTIAL AREAS ────────────────────────────────────────────
  if (
    coordinates.partialAreas &&
    typeof coordinates.partialAreas === "object"
  ) {
    for (const [pageKey, areas] of Object.entries(coordinates.partialAreas)) {
      const pageNum = Number(pageKey);
      if (isNaN(pageNum)) continue;

      const pageRecord = findRecordByPage(pageNum);
      if (!pageRecord?.name) continue;

      const source = path.join(pageImagesFolder, pageRecord.name);
      if (!fs.existsSync(source)) continue;

      for (let i = 0; i < areas.length; i++) {
        const { x, y, width, height } = areas[i];
        if ([x, y, width, height].some((v) => v <= 0)) continue;

        const targetName = `image_${pageNum}.png`;
        const targetPath = path.join(outputFolder, targetName);
        const tempPath = path.join(outputFolder, `.__tmp_${pageNum}_${i}.png`);

        try {
          await sharp(source)
            .extract({
              left: Math.round(x),
              top: Math.round(y),
              width: Math.round(width),
              height: Math.round(height),
            })
            .toFile(tempPath);

          fs.renameSync(tempPath, targetPath); // 🔒 safe overwrite

          results.push({
            type: "partial",
            page: pageNum,
            areaIndex: i + 1,
            image: targetName,
            coordinates: { x, y, width, height },
            originalImage: pageRecord.name,
          });

          console.log(`Page ${pageNum} area ${i + 1} written safely`);
        } catch (err) {
          console.error(`Page ${pageNum} area ${i + 1} failed:`, err.message);
        }
      }
    }
  }

  console.log(
    `Question image extraction finished — created ${results.length} files`,
  );
  return results;
};

// const extractQuestionImages = async (
//   coordinates,
//   pageImages, // array of documents from DB
//   pageImagesFolder,
//   outputFolder,
// ) => {
//   console.log(
//     "Starting question image extraction — total pages in DB:",
//     pageImages.length,
//   );

//   // Debug: show exactly what we received
//   console.log("Received pageImages contents:");
//   pageImages.forEach((img, index) => {
//     console.log(
//       `  index ${index}: page=${img.page} (${typeof img.page}), name=${img.name || "(missing name)"}`,
//     );
//   });

//   if (pageImages.length === 0) {
//     console.warn("No pages received → extraction will be empty");
//     return [];
//   }

//   if (!fs.existsSync(outputFolder)) {
//     fs.mkdirSync(outputFolder, { recursive: true });
//   }

//   const results = [];

//   // SAFE LOOKUP: find document by its page number
//   const findRecordByPage = (pageNum) =>
//     pageImages.find((record) => Number(record.page) === Number(pageNum));

//   // ── WHOLE PAGES ─────────────────────────────────────────────────────
//   if (
//     Array.isArray(coordinates.wholePages) &&
//     coordinates.wholePages.length > 0
//   ) {
//     for (const pageNum of coordinates.wholePages) {
//       const pageRecord = findRecordByPage(pageNum);
//       if (!pageRecord || !pageRecord.name) {
//         console.warn(`Whole page ${pageNum} → no matching record`);
//         continue;
//       }

//       const source = path.join(pageImagesFolder, pageRecord.name);
//       if (!fs.existsSync(source)) {
//         console.error(`Whole page ${pageNum} source missing: ${source}`);
//         continue;
//       }

//       const targetName = `image_${pageNum}.png`;
//       const targetPath = path.join(outputFolder, targetName);

//       try {
//         await sharp(source).toFile(targetPath);
//         console.log(`Whole page ${pageNum} → ${targetName}`);
//         results.push({
//           type: "whole",
//           page: pageNum,
//           image: targetName,
//           originalImage: pageRecord.name,
//         });
//       } catch (err) {
//         console.error(`Whole page ${pageNum} failed: ${err.message}`);
//       }
//     }
//   }

//   // ── PARTIAL AREAS ───────────────────────────────────────────────────
//   if (
//     coordinates.partialAreas &&
//     typeof coordinates.partialAreas === "object"
//   ) {
//     for (const [pageKey, areas] of Object.entries(coordinates.partialAreas)) {
//       const pageNum = Number(pageKey);
//       if (isNaN(pageNum)) continue;

//       const pageRecord = findRecordByPage(pageNum);
//       if (!pageRecord || !pageRecord.name) {
//         console.warn(`Partial page ${pageNum} → no matching record`);
//         continue;
//       }

//       const source = path.join(pageImagesFolder, pageRecord.name);
//       if (!fs.existsSync(source)) {
//         console.error(`Partial page ${pageNum} source missing: ${source}`);
//         continue;
//       }

//       const sharpSrc = sharp(source);

//       for (let i = 0; i < areas.length; i++) {
//         const { x, y, width, height } = areas[i];

//         if ([x, y, width, height].some((v) => v == null || v <= 0)) {
//           console.warn(`Invalid coords on page ${pageNum} area ${i + 1}`);
//           continue;
//         }

//         const targetName = `image_${pageNum}.png`;
//         const targetPath = path.join(outputFolder, targetName);

//         try {
//           await sharpSrc
//             .clone()
//             .extract({
//               left: Math.round(x),
//               top: Math.round(y),
//               width: Math.round(width),
//               height: Math.round(height),
//             })
//             .toFile(targetPath);

//           console.log(`Page ${pageNum} area ${i + 1} → ${targetName}`);

//           results.push({
//             type: "partial",
//             page: pageNum,
//             areaIndex: i + 1,
//             image: targetName,
//             coordinates: { x, y, width, height },
//             originalImage: pageRecord.name,
//           });
//         } catch (err) {
//           console.error(`Page ${pageNum} area ${i + 1} failed: ${err.message}`);
//         }
//       }
//     }
//   }

//   console.log(
//     `Question image extraction finished — created ${results.length} files`,
//   );
//   return results;
// };

//   coordinates,
//   pageImages,
//   pageImagesFolder,
//   outputFolder
// ) => {
//   if (!fs.existsSync(outputFolder)) {
//     fs.mkdirSync(outputFolder, { recursive: true });
//   }

//   const results = [];
//   let imageCounter = 1; // 🔥 GLOBAL COUNTER

//   // Helper to find page image safely
//   const findPageImage = (page) =>
//     pageImages.find(img =>
//       img.name.match(new RegExp(`page-0*${page}\\.png$`))
//     );

//   /* ================= WHOLE PAGES ================= */
//   if (Array.isArray(coordinates.wholePages)) {
//     for (const page of coordinates.wholePages) {
//       const pageImage = findPageImage(page);
//       if (!pageImage) {
//         console.warn(`⚠️ Page ${page}: image not found`);
//         continue;
//       }

//       const sourcePath = path.join(pageImagesFolder, pageImage.name);
//       const outputName = `image_${imageCounter}.png`;
//       const outputPath = path.join(outputFolder, outputName);

//       await sharp(sourcePath).toFile(outputPath);

//       results.push({
//         type: "whole",
//         page,
//         image: outputName,
//       });

//       imageCounter++; // ✅ increment
//     }
//   }

//   /* ================= PARTIAL AREAS ================= */
//   if (coordinates.partialAreas) {
//     for (const [pageStr, areas] of Object.entries(coordinates.partialAreas)) {
//       const page = Number(pageStr);
//       const pageImage = findPageImage(page);
//       if (!pageImage) {
//         console.warn(`⚠️ Page ${page}: image not found`);
//         continue;
//       }

//       const sourcePath = path.join(pageImagesFolder, pageImage.name);

//       for (const area of areas) {
//         const { x, y, width, height } = area;
//         if (width <= 0 || height <= 0) continue;

//         const outputName = `image_${imageCounter}.png`;
//         const outputPath = path.join(outputFolder, outputName);

//         await sharp(sourcePath)
//           .extract({
//             left: Math.round(x),
//             top: Math.round(y),
//             width: Math.round(width),
//             height: Math.round(height),
//           })
//           .toFile(outputPath);

//         results.push({
//           type: "partial",
//           page,
//           image: outputName,
//         });

//         imageCounter++; // ✅ increment
//       }
//     }
//   }

//   console.log(`📊 Total question images extracted: ${results.length}`);
//   return results;
// };

// const assigningTask = async (req, res) => {
//   const { userId, subjectCode, questiondefinitionId, bookletsToAssign } =
//     req.body;
//   console.log(
//     "userId,  subjectCode,questionDefinitionId, bookletsToAssign",
//     userId,
//     subjectCode,
//     questiondefinitionId,
//     bookletsToAssign,
//   );

//   const session = await mongoose.startSession();

//   try {
//     session.startTransaction();

//     if (!userId || !subjectCode || !questiondefinitionId || !bookletsToAssign) {
//       return res.status(400).json({ message: "All fields are required" });
//     }

//     if (!isValidObjectId(userId)) {
//       return res.status(400).json({ message: "Invalid user ID." });
//     }

//     const user = await User.findById(userId);

//     if (!user) {
//       return res.status(404).json({ message: "User not found" });
//     }

//     const subjectCodes = user.subjectCode;

//     if (!subjectCodes || subjectCodes.length === 0) {
//       return res
//         .status(404)
//         .json({ message: "No subjects found for the user." });
//     }

//     const subjectDetails = await Subject.find({ _id: { $in: subjectCodes } });
//     // console.log("subjectDetails", subjectDetails);

//     // If no subjects found
//     if (subjectDetails.length === 0) {
//       return res
//         .status(404)
//         .json({ message: "No subjects found for the given IDs." });
//     }

//     // Check if the subject code exists
//     const subject = subjectDetails.find(
//       (subject) => subject.code === subjectCode,
//     );

//     if (!subject) {
//       return res.status(404).json({
//         message: "Subject not found (upload master and question booklet).",
//       });
//     }

//     // Check if the folder for the subject code exists
//     const rootFolder = path.join(__dirname, "processedFolder");
//     const subjectFolder = path.join(rootFolder, subjectCode);

//     if (!fs.existsSync(subjectFolder)) {
//       return res.status(404).json({ message: "Subject folder not found." });
//     }

//     // Get all PDFs in the folder
//     const allPdfs = fs
//       .readdirSync(subjectFolder)
//       .filter((file) => file.endsWith(".pdf"));

//     // Get already assigned PDFs for this subjectCode
//     // const assignedPdfs = await AnswerPdf.find({
//     //   taskId: { $in: await Task.find({ subjectCode }).select("_id") },
//     // });

//     // const assignedPdfNames = assignedPdfs.map((pdf) => pdf.answerPdfName);

//     // // Find unassigned PDFs
//     // const unassignedPdfs = allPdfs.filter(
//     //   (pdf) => !assignedPdfNames.includes(pdf)
//     // );

//     // if (unassignedPdfs.length === 0) {
//     //   return res
//     //     .status(400)
//     //     .json({ message: "All booklets are already assigned." });
//     // }
//     // SAME PDF CAN BE ASSIGNED TO MULTIPLE EVALUATORS

//     const taskIds = await Task.find({ userId }).distinct("_id");

//     console.log("taskIds", taskIds);

//     const startOfDay = new Date();
//     startOfDay.setHours(0, 0, 0, 0);

//     const endOfDay = new Date();
//     endOfDay.setHours(23, 59, 59, 999);

//     const todayPending = await AnswerPdf.countDocuments({
//       taskId: { $in: taskIds },
//       status: "false",
//       assignedDate: { $gte: startOfDay, $lte: endOfDay },
//     }).session(session);

//     // validate total assignment limit
//     // if (previouslyAssigned + Number(bookletsToAssign) > user.maxBooklets) {
//     //   return res.status(400).json({
//     //     message: `User can be assigned maximum ${user.maxBooklets} booklets. Already assigned ${previouslyAssigned}, requested ${bookletsToAssign}.`,
//     //   });
//     // }

//     const dailyLimit = user.maxBooklets; // per-day limit
//     const availableToday = Math.max(0, dailyLimit - todayPending);

//     if (Number(bookletsToAssign) > availableToday) {
//       return res.status(400).json({
//         message: `Daily limit exceeded. Available today: ${availableToday}, requested: ${bookletsToAssign}`,
//       });
//     }

//     console.log("allpdfs", allPdfs.length);

//     const pdfsToBeAssigned = allPdfs.slice(0, bookletsToAssign);

//     console.log("pdfsToBeAssigned", pdfsToBeAssigned.length);

//     if (pdfsToBeAssigned.length === 0) {
//       return res.status(400).json({ message: "No PDFs found to assign." });
//     }

//     // Determine the number of PDFs to assign in this request

//     // Create a new task for this assignment
//     let task = await Task.findOne({
//       userId: user._id,
//       subjectCode,
//     }).session(session);

//     // If NO existing task → create one
//     // if (!task) {
//     //   task = new Task({
//     //     subjectCode,
//     //     userId: user._id,
//     //     questionDefinitionId: questionDefinitionId,
//     //     totalBooklets: 0,
//     //     status: "inactive",
//     //     currentFileIndex: 1,
//     //   });

//     //   await task.save({ session });
//     // }
//     if (task) {
//       task.questiondefinitionId = questiondefinitionId; // ✅ FIX
//     } else {
//       task = new Task({
//         subjectCode,
//         userId: user._id,
//         questiondefinitionId,
//         totalBooklets: 0,
//         status: "inactive",
//         currentFileIndex: 1,
//       });
//     }

//     await task.save({ session });

//     // Increase task booklet count
//     task.totalBooklets += pdfsToBeAssigned.length;
//     await task.save({ session });

//     // Save the assigned PDFs in the AnswerPdf model
//     const answerPdfDocs = pdfsToBeAssigned.map((pdf) => ({
//       taskId: task._id,
//       answerPdfName: pdf,
//       status: "false",
//       assignedDate: new Date(),
//     }));

//     await AnswerPdf.insertMany(answerPdfDocs, { session });

//     // =========================
//     //   GLOBAL COUNTS LOGIC
//     // =========================

//     // 1️⃣ All tasks created for this subject (GLOBAL)
//     const subjectTaskIds = await Task.find({ subjectCode })
//       .session(session)
//       .distinct("_id");

//     const allocated = await AnswerPdf.countDocuments({
//       taskId: { $in: subjectTaskIds },
//     }).session(session);
//     console.log("GLOBAL allocated:", allocated);

//     // 3️⃣ evaluation_pending = ALL PDFs where status:false (GLOBAL)
//     const evaluation_pending = await AnswerPdf.countDocuments({
//       taskId: { $in: subjectTaskIds },
//       status: "false",
//     }).session(session);

//     // 4️⃣ evaluated = ALL PDFs where status:true (GLOBAL)
//     const evaluated = await AnswerPdf.countDocuments({
//       taskId: { $in: subjectTaskIds },
//       status: "true",
//     }).session(session);

//     // 5️⃣ unAllocated = total PDFs - allocated
//     let unAllocated = allPdfs.length - allocated;
//     if (unAllocated < 0) unAllocated = 0;

//     console.log("GLOBAL allocated:", allocated);
//     console.log("GLOBAL evaluation_pending:", evaluation_pending);
//     console.log("GLOBAL evaluated:", evaluated);
//     console.log("GLOBAL unAllocated:", unAllocated);

//     // 6️⃣ Update subject folder document
//     await SubjectFolderModel.findOneAndUpdate(
//       { folderName: subjectCode },
//       {
//         $set: {
//           allocated,
//           evaluation_pending,
//           evaluated,
//           unAllocated,
//           updatedAt: new Date(),
//         },
//       },
//       { session },
//     );

//     await session.commitTransaction();

//     return res.status(201).json({
//       message: `${pdfsToBeAssigned.length} Booklets assigned successfully.`,
//       assignedPdfs: pdfsToBeAssigned,
//     });
//   } catch (error) {
//     session.endSession();
//     console.error("Error assigning task:", error);
//     return res
//       .status(500)
//       .json({ error: "An error occurred while assigning the task." });
//   }
// };

const assigningTaskWorkers = async (jobs) => {
  console.log("jobs", jobs);

  const grouped = jobs.reduce((acc, job) => {
    if (!acc[job.subjectCode]) {
      acc[job.subjectCode] = [];
    }

    acc[job.subjectCode].push(job);

    return acc;
  }, {});

  try {
    for (const job of jobs) {
      const { userId, subjectCode, questiondefinitionId, taskId } = job;

      console.log("🔄 Background processing started for:", {
        userId,
        subjectCode,
        questiondefinitionId,
        taskId,
      });

      // 🔹 1. Fetch task
      const task = await Task.findById(taskId);
      if (!task) {
        console.log(`Task not found: ${taskId}`);
        continue;
      }

      // 🔹 2. Fetch subject + schema
      const subject = await Subject.findOne({ code: subjectCode });
      if (!subject) {
        console.log(`Subject not found: ${subjectCode}`);
        continue;
      }

      const courseSchemaRel = await SubjectSchemaRelation.findOne({
        subjectId: subject._id,
      });
      if (!courseSchemaRel) {
        console.log("Schema relation not found");
        continue;
      }

      const schemaDetails = await Schema.findById(courseSchemaRel.schemaId);
      if (!schemaDetails) {
        console.log("Schema not found");
        continue;
      }

      // 🔹 3. Folder paths
      const rootFolder = path.join(__dirname, "processedFolder");
      const subjectFolder = path.join(rootFolder, task.subjectCode);
      if (!fs.existsSync(subjectFolder)) {
        console.log(`Subject folder missing: ${subjectFolder}`);
        continue;
      }

      const extractedBookletsFolder = path.join(
        subjectFolder,
        "extractedBooklets",
      );
      if (!fs.existsSync(extractedBookletsFolder)) {
        fs.mkdirSync(extractedBookletsFolder, { recursive: true });
      }

      // 🔹 4. Get assigned PDFs for this task
      const assignedPdfs = await AnswerPdf.find({
        taskId: task._id,
        questiondefinitionId,
      });

      if (!assignedPdfs.length) {
        console.log(`No PDFs assigned for task ${taskId}`);
        continue;
      }

      // 🔹 5. Extract images PDF by PDF
      const questionDef =
        await QuestionDefinition.findById(questiondefinitionId);

      const questionPages = new Set(questionDef.page);

      const limit = pLimit(22);

      await Promise.all(
        assignedPdfs.map((pdfDoc) =>
          limit(async () => {
            const pdfPath = path.join(subjectFolder, pdfDoc.answerPdfName);

            if (!fs.existsSync(pdfPath)) return;

            const bookletName = path.basename(pdfDoc.answerPdfName, ".pdf");

            const bookletFolder = path.join(
              extractedBookletsFolder,
              bookletName,
            );
            if (!fs.existsSync(bookletFolder)) {
              fs.mkdirSync(bookletFolder, { recursive: true });
            }

            const alreadyExtracted = await AnswerPdfImage.exists({
              answerPdfId: pdfDoc._id,
              questiondefinitionId,
            });

            if (alreadyExtracted) {
              console.log(`Skipping ${pdfDoc.answerPdfName}`);
              return;
            }

            const imageAlreadyExist = fs.readdirSync(bookletFolder);

            const lockFile = path.join(bookletFolder, ".extract.lock");
            if (imageAlreadyExist.length == 0) {
              if (fs.existsSync(lockFile)) {
                console.log(`Locked ${pdfDoc.answerPdfName}`);
                return;
              }

              fs.writeFileSync(lockFile, "LOCK");
            }

            try {
              console.log(`📤 Extracting ${pdfDoc.answerPdfName}`);

              let imageFiles;

              if (imageAlreadyExist.length == 0) {
                imageFiles = await extractImagesFromPdf(pdfPath, bookletFolder);
              }

              const images =
                imageAlreadyExist == 0 ? imageFiles : imageAlreadyExist;

              console.log("Image", images);

              const imageDocs = images
                .map((img) => {
                  const match = img.match(/image_(\d+)\.png$/);

                  if (!match) return null;

                  const pageNumber = parseInt(match[1], 10);

                  if (!questionPages.has(pageNumber)) {
                    return null;
                  }

                  return {
                    answerPdfId: pdfDoc._id,
                    questiondefinitionId,
                    name: img,
                    page: pageNumber,
                    status: "notVisited",
                  };
                })
                .filter(Boolean);

              console.log("imageDocs", imageDocs);

              if (imageDocs.length) {
                await AnswerPdfImage.insertMany(imageDocs);
              }
            } catch (err) {
              console.error(`❌ Failed ${pdfDoc.answerPdfName}`, err);
            } finally {
              if (fs.existsSync(lockFile)) {
                fs.unlinkSync(lockFile);
              }
            }
          }),
        ),
      );

      console.log(`✅ Completed extraction for task ${taskId}`);
    }

    console.log("🎉 Background assignment worker finished successfully");
  } catch (err) {
    console.error("❌ Background worker failed:", err);
  }
};

const assigningTask = async (req, res) => {
  // 1. Extract the assignments array from the new payload structure
  const { assignments } = req.body;

  console.log("assognments", assignments);

  if (!assignments || !Array.isArray(assignments) || assignments.length === 0) {
    return res.status(400).json({ message: "No assignments data provided." });
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    // Track assigned PDFs across all users in this request to return in response
    const allAssignedInThisRequest = [];
    // Store the subjectCode from the first assignment (assuming batch is same subject)
    // If subjects differ per assignment, move folder logic inside the loop
    const primarySubjectCode = assignments[0].subjectCode;
    const backgroundJobs = [];

    // 2. Loop through each assignment in the payload
    for (const item of assignments) {
      const { userId, subjectCode, questiondefinitionId, bookletsToAssign } =
        item;

      // Basic validation for each item
      if (
        !userId ||
        !subjectCode ||
        !questiondefinitionId ||
        bookletsToAssign === undefined
      ) {
        throw new Error(`Missing fields for user: ${userId}`);
      }

      const user = await User.findById(userId).session(session);
      if (!user) throw new Error(`User not found: ${userId}`);

      // Folder and PDF logic (Assuming files are in processedFolder/subjectCode)
      const subjectFolder = path.join(
        __dirname,
        "processedFolder",
        subjectCode,
      );
      if (!fs.existsSync(subjectFolder)) {
        throw new Error(`Subject folder not found for ${subjectCode}`);
      }

      const allPdfs = fs
        .readdirSync(subjectFolder)
        .filter((file) => file.endsWith(".pdf"));

      // 3. Daily Limit Validation
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);

      const taskIds = await Task.find({ userId })
        .distinct("_id")
        .session(session);

      const todayPending = await AnswerPdf.countDocuments({
        taskId: { $in: taskIds },
        status: "false",
        assignedDate: { $gte: startOfDay, $lte: endOfDay },
      }).session(session);

      const availableToday = Math.max(0, user.maxBooklets - todayPending);
      if (Number(bookletsToAssign) > availableToday) {
        throw new Error(
          `Daily limit exceeded for user ${user.email}. Available: ${availableToday}`,
        );
      }

      // 4. PDF Selection
      // Note: If you want to ensure the SAME PDF isn't assigned to the SAME user twice,
      // you may need to filter 'allPdfs' based on existing AnswerPdf records.
      const pdfsToBeAssigned = allPdfs.slice(0, bookletsToAssign);
      if (pdfsToBeAssigned.length === 0) {
        throw new Error(`No PDFs found to assign for subject ${subjectCode}`);
      }

      // 5. Task Upsert
      let task = await Task.findOne({
        userId,
        subjectCode,
        questiondefinitionId,
      }).session(session);
      if (task) {
        task.questiondefinitionId = questiondefinitionId;
        task.totalBooklets += pdfsToBeAssigned.length;
        task.status = "inactive";
      } else {
        task = new Task({
          subjectCode,
          userId,
          questiondefinitionId,
          totalBooklets: pdfsToBeAssigned.length,
          status: "inactive",
          currentFileIndex: 1,
        });
      }
      await task.save({ session });

      // 6. Create AnswerPdf Records
      const answerPdfDocs = pdfsToBeAssigned.map((pdf) => ({
        taskId: task._id,
        answerPdfName: pdf,
        questiondefinitionId: task.questiondefinitionId,
        status: "false",
        assignedDate: new Date(),
      }));

      await AnswerPdf.insertMany(answerPdfDocs, { session });
      allAssignedInThisRequest.push(...pdfsToBeAssigned);

      backgroundJobs.push({
        userId,
        subjectCode,
        questiondefinitionId,
        taskId: task._id,
      });
    }

    // 7. Update Global Counts (Outside the loop for efficiency)
    // We update based on the primarySubjectCode from the batch
    const subjectTaskIds = await Task.find({ subjectCode: primarySubjectCode })
      .session(session)
      .distinct("_id");

    console.log("subject Task Id", subjectTaskIds);

    // const allocated = await AnswerPdf.countDocuments({
    //   taskId: { $in: subjectTaskIds },
    // }).session(session);

    // const allocatedAgg = await AnswerPdf.aggregate([
    //   {
    //     $match: {
    //       taskId: { $in: subjectTaskIds },
    //     },
    //   },
    //   {
    //     $group: {
    //       _id: "$answerPdfName", // 🔑 DISTINCT PDF NAME
    //     },
    //   },
    //   {
    //     $count: "allocated",
    //   },
    // ]);

    // const allocated = allocatedAgg[0]?.allocated || 0;

    const allocated = (
      await AnswerPdf.distinct("answerPdfName", {
        taskId: { $in: subjectTaskIds },
      }).session(session)
    ).length;

    console.log("allocated", allocated);

    const evaluationPendingAgg = await AnswerPdf.aggregate([
      {
        $match: {
          taskId: { $in: subjectTaskIds },
          status: "false",
        },
      },
      {
        $group: {
          _id: "$answerPdfName",
        },
      },
      {
        $count: "evaluation_pending",
      },
    ]).session(session);

    const evaluation_pending = evaluationPendingAgg[0]?.evaluation_pending || 0;
    console.log("evaluatedpending", evaluation_pending);

    const evaluatedAgg = await AnswerPdf.aggregate([
      {
        $match: {
          taskId: { $in: subjectTaskIds },
          status: "true",
        },
      },
      {
        $group: {
          _id: "$answerPdfName",
        },
      },
      {
        $count: "evaluated",
      },
    ]).session(session);

    const evaluated = evaluatedAgg[0]?.evaluated || 0;

    // Get folder count again for unAllocated math
    const primaryFolder = path.join(
      __dirname,
      "processedFolder",
      primarySubjectCode,
    );
    const totalFiles = fs
      .readdirSync(primaryFolder)
      .filter((f) => f.endsWith(".pdf")).length;
    console.log("Total files are", totalFiles);

    await SubjectFolderModel.findOneAndUpdate(
      { folderName: primarySubjectCode },
      {
        $set: {
          allocated,
          evaluation_pending,
          evaluated,
          unAllocated: Math.max(0, totalFiles - allocated),
          updatedAt: new Date(),
        },
      },
      { session },
    );

    await session.commitTransaction();
    res.status(201).json({
      message: "Batch assignment successful",
      assignedCount: allAssignedInThisRequest.length,
    });

    setImmediate(() => {
      assigningTaskWorkers(backgroundJobs);
    });
  } catch (error) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }
    console.error("Error assigning task:", error);
    res.status(500).json({ error: error.message || "An error occurred." });
  } finally {
    session.endSession();
  }
};

const assignBookletWiseTask = async (req, res) => {
  try {
    const { userId, subjectCode, bookletsToAssign } = req.body;

    if (!userId || !subjectCode || !bookletsToAssign) {
      return res.status(400).json({ message: "All fields required" });
    }

    const subjectFolder = path.join(__dirname, "processedFolder", subjectCode);

    if (!fs.existsSync(subjectFolder)) {
      return res.status(404).json({ message: "Subject folder not found" });

      
    }


    const subjectTaskIds1 = await BookletTask.find({ subjectCode }).distinct(
      "_id",
    );

     const allocated1 = (
      await BookletAnswerPdf.distinct("answerPdfName", {
        bookletTaskId: { $in: subjectTaskIds1 },
      })
    )


    console.log("allocated1", allocated1);
    console.log("subjectTaskIds1", subjectTaskIds1);

    const allPdfs = fs
      .readdirSync(subjectFolder)
      .filter((f) => f.endsWith(".pdf"));

      console.log("allPdfs", allPdfs);

    if (!allPdfs.length) {
      return res.status(400).json({ message: "No PDFs available" });
    }


    const remainingPdfs = allPdfs.filter(
  (pdf) => !allocated1.includes(pdf)
);

    // Random shuffle using Fisher-Yates Algorithm
    const shuffledPdfs = [...remainingPdfs];

    for (let i = shuffledPdfs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledPdfs[i], shuffledPdfs[j]] = [shuffledPdfs[j], shuffledPdfs[i]];
    }

    // Pick requested number of PDFs
    const pdfsToAssign = shuffledPdfs.slice(
      0,
      Number(bookletsToAssign)
    );

    console.log("pdfsToAssign", pdfsToAssign);

    if (!pdfsToAssign.length) {
      return res.status(400).json({ message: "No PDFs selected to assign" });
    }

    /* ---------------- VALIDATE USER LIMIT ---------------- */

const user = await User.findById(userId);

if (!user) {
  return res.status(404).json({
    success: false,
    message: "User not found",
  });
}

const maximumBooklets = user.maxBooklets || 0;

let assignedBooklets = 0;

if (user.limitType === "perDay") {
  // TESTING MODE: last 30 seconds
  const startOfWindow = new Date(Date.now() - 30 * 1000);
  const endOfWindow = new Date();

  const result = await BookletTask.aggregate([
    {
      $match: {
        userId: user._id,
        status: { $in: ["active", "inactive"] },
        createdAt: {
          $gte: startOfWindow,
          $lte: endOfWindow,
        },
      },
    },
    {
      $group: {
        _id: null,
        total: { $sum: "$totalBooklets" },
      },
    },
  ]);

  assignedBooklets = result.length ? result[0].total : 0;
} else {
  // TOTAL LIMIT
  const result = await BookletTask.aggregate([
    {
      $match: {
        userId: user._id,
        status: { $in: ["active", "inactive"] },
      },
    },
    {
      $group: {
        _id: null,
        total: { $sum: "$totalBooklets" },
      },
    },
  ]);

  assignedBooklets = result.length ? result[0].total : 0;
}

const remainingCapacity = Math.max(
  0,
  maximumBooklets - assignedBooklets,
);

if (Number(bookletsToAssign) > remainingCapacity) {
  return res.status(400).json({
    success: false,
    message: `Cannot assign ${bookletsToAssign} booklet(s). User can receive only ${remainingCapacity} more booklet(s).`,
    limitType: user.limitType,
    maxBooklets: maximumBooklets,
    assignedBooklets,
    remainingCapacity,
  });
}

    /* ---------------- CREATE TASK ---------------- */

    const bookletTask = new BookletTask({
      subjectCode,
      userId,
      totalBooklets: pdfsToAssign.length,
      status: "inactive",
      currentFileIndex: 1,
      taskType: "booklet",
    });

    await bookletTask.save();

    /* ---------------- CREATE ANSWER PDF DOCS ---------------- */

    const bookletDocsPayload = pdfsToAssign.map((pdf) => ({
      bookletTaskId: bookletTask._id,
      answerPdfName: pdf,
      assignedDate: new Date(),
      status: "false",
    }));

    const insertedBookletDocs =
      await BookletAnswerPdf.insertMany(bookletDocsPayload);

    /* ---------------------------------------------------- */
    /* 📊 UPDATE SUBJECT FOLDER COUNTS (BOOKLET WISE)      */
    /* ---------------------------------------------------- */

    // 1️⃣ Get all booklet task IDs for this subject
    const subjectTaskIds = await BookletTask.find({ subjectCode }).distinct(
      "_id",
    );

    console.log("subjectTaskIds", subjectTaskIds);

    // 2️⃣ allocated (distinct booklet names)
    const allocated = (
      await BookletAnswerPdf.distinct("answerPdfName", {
        bookletTaskId: { $in: subjectTaskIds },
      })
    ).length;

    // 3️⃣ evaluation_pending
    const evaluationPendingAgg = await BookletAnswerPdf.aggregate([
      {
        $match: {
          bookletTaskId: { $in: subjectTaskIds },
          status: "false",
        },
      },
      {
        $group: { _id: "$answerPdfName" },
      },
      {
        $count: "evaluation_pending",
      },
    ]);

    const evaluation_pending = evaluationPendingAgg[0]?.evaluation_pending || 0;

    // 4️⃣ evaluated
    const evaluatedAgg = await BookletAnswerPdf.aggregate([
      {
        $match: {
          bookletTaskId: { $in: subjectTaskIds },
          status: "true",
        },
      },
      {
        $group: { _id: "$answerPdfName" },
      },
      {
        $count: "evaluated",
      },
    ]);
    

    console.log("evaluatedAgg", evaluationPendingAgg);

    const evaluated = evaluatedAgg[0]?.evaluated || 0;

    // 5️⃣ total PDFs in folder
    const totalFiles = allPdfs.length;

    // 6️⃣ unAllocated
    const unAllocated = Math.max(0, totalFiles - allocated);

    // 7️⃣ Update subject folder
    await SubjectFolderModel.findOneAndUpdate(
      { folderName: subjectCode },
      {
        $set: {
          allocated,
          evaluation_pending,
          evaluated,
          unAllocated,
          updatedAt: new Date(),
        },
      },
    );

    /* ---------------- SEND RESPONSE IMMEDIATELY ---------------- */

    res.status(201).json({
      success: true,
      message: "Booklet-wise task created successfully",
      taskId: bookletTask._id,
      totalAssigned: insertedBookletDocs.length,
    });

    /* ===================================================== */
    /* 🚀 BACKGROUND IMAGE EXTRACTION STARTS HERE          */
    /* ===================================================== */
    const limit = pLimit(10);
    setImmediate(async () => {
      console.log("🚀 Background extraction started...");

      await Promise.all(
        insertedBookletDocs.map(async (pdfDoc) =>
          limit(async () => {
            try {
              const pdfPath = path.join(subjectFolder, pdfDoc.answerPdfName);

              if (!fs.existsSync(pdfPath)) {
                console.warn(`PDF not found: ${pdfDoc.answerPdfName}`);
                return;
              }

              const extractedFolder = path.join(
                subjectFolder,
                "bookletWiseExtracted",
                pdfDoc.answerPdfName.replace(".pdf", ""),
              );

              fs.mkdirSync(extractedFolder, { recursive: true });

              console.log(`📤 Extracting images from ${pdfDoc.answerPdfName}`);

              const imageFiles = await extractImagesFromPdf(
                pdfPath,
                extractedFolder,
              );

              if (!imageFiles || !imageFiles.length) {
                console.warn("No images extracted");
                return;
              }

              const imageDocs = imageFiles.map((img) => {
                const match = img.match(/image_(\d+)\.png$/);

                return {
                  bookletAnswerPdfId: pdfDoc._id,
                  name: img,
                  page: match ? parseInt(match[1], 10) : 1,
                  status: "notVisited",
                };
              });

              await BookletAnswerPdfImage.insertMany(imageDocs);

              console.log(
                `✅ Stored ${imageDocs.length} images for ${pdfDoc.answerPdfName}`,
              );
            } catch (err) {
              console.error(
                `❌ Background extraction failed for ${pdfDoc.answerPdfName}`,
                err,
              );
            }
          }),
        ),
      );

      console.log("🎉 Background extraction completed.");
    });
  } catch (error) {
    console.error("❌ Error in assignBookletWiseTask:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create booklet-wise task",
      error: error.message,
    });
  }
};

const assignQABookletTask = async (req, res) => {
  try {
    const { userId, subjectCode, percentage } = req.body;

    if (!userId || !subjectCode || !percentage) {
      return res.status(400).json({
        success: false,
        message: "userId, subjectCode and percentage are required",
      });
    }

    if (percentage <= 0 || percentage > 100) {
      return res.status(400).json({
        success: false,
        message: "Percentage must be between 1 and 100",
      });
    }

    const subjectFolder = path.join(
      __dirname,
      "processedFolder",
      subjectCode
    );

    if (!fs.existsSync(subjectFolder)) {
      return res.status(404).json({
        success: false,
        message: "Subject folder not found",
      });
    }

    /* ---------------------------------------------------- */
    /* GET ALREADY ASSIGNED BOOKLETS                        */
    /* ---------------------------------------------------- */

    const evaluatorTaskIds = await BookletTask.find({
      subjectCode,
    }).distinct("_id");

    const alreadyAssignedBooklets = await BookletAnswerPdf.distinct(
      "answerPdfName",
      {
        bookletTaskId: { $in: evaluatorTaskIds },
      }
    );

    console.log(
      "alreadyAssignedBooklets",
      alreadyAssignedBooklets
    );

    /* ---------------------------------------------------- */
    /* GET ALL PDFs                                         */
    /* ---------------------------------------------------- */

    const allPdfs = fs
      .readdirSync(subjectFolder)
      .filter((file) => file.endsWith(".pdf"));

    if (!allPdfs.length) {
      return res.status(400).json({
        success: false,
        message: "No PDFs found in subject folder",
      });
    }

    /* ---------------------------------------------------- */
    /* UNASSIGNED PDFs ONLY                                 */
    /* ---------------------------------------------------- */

    const unassignedPdfs = allPdfs.filter(
      (pdf) => !alreadyAssignedBooklets.includes(pdf)
    );

    if (!unassignedPdfs.length) {
      return res.status(400).json({
        success: false,
        message: "No unassigned PDFs available",
      });
    }

    /* ---------------------------------------------------- */
    /* CALCULATE QA SAMPLE SIZE                             */
    /* ---------------------------------------------------- */

    const bookletCount = Math.ceil(
      (unassignedPdfs.length * Number(percentage)) / 100
    );

    if (bookletCount <= 0) {
      return res.status(400).json({
        success: false,
        message: "No PDFs selected from percentage",
      });
    }

    /* ---------------------------------------------------- */
    /* RANDOM SHUFFLE                                       */
    /* ---------------------------------------------------- */

    const shuffledPdfs = [...unassignedPdfs];

    for (let i = shuffledPdfs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));

      [shuffledPdfs[i], shuffledPdfs[j]] = [
        shuffledPdfs[j],
        shuffledPdfs[i],
      ];
    }

    const selectedPdfs = shuffledPdfs.slice(
      0,
      bookletCount
    );

    console.log("QA Percentage:", percentage);
    console.log(
      "Unassigned PDFs:",
      unassignedPdfs.length
    );
    console.log(
      "Selected PDFs:",
      selectedPdfs.length
    );

    /* ---------------------------------------------------- */
    /* CREATE QA TASK                                       */
    /* ---------------------------------------------------- */

    const qaTask = new QABookletTask({
      subjectCode,
      userId,
      percentage,
      totalBooklets: selectedPdfs.length,
      status: "inactive",
      currentFileIndex: 1,
      taskType: "booklet",
    });

    await qaTask.save();

    /* ---------------------------------------------------- */
    /* CREATE QA BOOKLET DOCS                               */
    /* ---------------------------------------------------- */

    const qaBookletPayload = selectedPdfs.map((pdf) => ({
      qaTaskId: qaTask._id,
      answerPdfName: pdf,
      assignedDate: new Date(),
      status: "false",
    }));

    const insertedDocs =
      await QABookletAnswerPdf.insertMany(
        qaBookletPayload
      );

    /* ---------------------------------------------------- */
/* SEND RESPONSE IMMEDIATELY                            */
/* ---------------------------------------------------- */

res.status(201).json({
  success: true,
  message: "QA task assigned successfully",
  taskId: qaTask._id,
  percentage,
  totalAvailable: unassignedPdfs.length,
  totalAssigned: insertedDocs.length,
  assignedBooklets: selectedPdfs,
});

/* ===================================================== */
/* 🚀 BACKGROUND IMAGE EXTRACTION STARTS HERE           */
/* ===================================================== */

const limit = pLimit(10);

setImmediate(async () => {
  console.log("🚀 QA Background extraction started...");

  await Promise.all(
    insertedDocs.map(async (pdfDoc) =>
      limit(async () => {
        try {
          const pdfPath = path.join(
            subjectFolder,
            pdfDoc.answerPdfName
          );

          if (!fs.existsSync(pdfPath)) {
            console.warn(
              `PDF not found: ${pdfDoc.answerPdfName}`
            );
            return;
          }

          const extractedFolder = path.join(
            subjectFolder,
            "qaBookletWiseExtracted",
            pdfDoc.answerPdfName.replace(".pdf", "")
          );

          fs.mkdirSync(extractedFolder, {
            recursive: true,
          });

          console.log(
            `📤 Extracting QA images from ${pdfDoc.answerPdfName}`
          );

          const imageFiles =
            await extractImagesFromPdf(
              pdfPath,
              extractedFolder
            );

          if (!imageFiles || !imageFiles.length) {
            console.warn(
              `No images extracted for ${pdfDoc.answerPdfName}`
            );
            return;
          }

          const imageDocs = imageFiles.map((img) => {
            const match =
              img.match(/image_(\d+)\.png$/);

            return {
              qaBookletAnswerPdfId: pdfDoc._id,
              name: img,
              page: match
                ? parseInt(match[1], 10)
                : 1,
              status: "notVisited",
            };
          });

          await QABookletAnswerPdfImage.insertMany(
            imageDocs
          );

          console.log(
            `✅ Stored ${imageDocs.length} QA images for ${pdfDoc.answerPdfName}`
          );
        } catch (err) {
          console.error(
            `❌ QA extraction failed for ${pdfDoc.answerPdfName}`,
            err
          );
        }
      })
    )
  );

  console.log(
    "🎉 QA Background extraction completed."
  );
});
  } catch (error) {
    console.error(
      "Error in assignQABookletTask:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to assign QA task",
      error: error.message,
    });
  }
};

const getBookletTaskById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid Task ID" });
    }

    /* ---------------------------------------------------- */
    /* 1️⃣ FETCH TASK                                       */
    /* ---------------------------------------------------- */

    const task = await BookletTask.findById(id);
    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }
    console.log("TASK EVALUATOR =", task.evaluatorId);

    /* ---------------------------------------------------- */
    /* 🆕 FETCH USER NAME USING userId                      */
    /* ---------------------------------------------------- */

    const user = await User.findById(task.userId).select("name");

    const taskWithUsername = {
      ...task.toObject(),
      username: user ? user.name : "NA",
    };

    /* ---------------------------------------------------- */
    /* 2️⃣ HANDLE TIMER LOGIC                               */
    /* ---------------------------------------------------- */

    let remainingSeconds = 0;

    if (!task.startTime) {
      task.startTime = new Date();
      task.lastResumedAt = new Date();
      task.status = "active";
      await task.save();
    }

    if (task.remainingTimeInSec != null) {
      const elapsed = Math.floor((new Date() - task.lastResumedAt) / 1000);
      remainingSeconds = Math.max(task.remainingTimeInSec - elapsed, 0);
    } else {
      // Get schema maxTime
      const subject = await Subject.findOne({ code: task.subjectCode });
      const schemaRelation = await SubjectSchemaRelation.findOne({
        subjectId: subject._id,
      });

      const schemaDetails = await Schema.findById(schemaRelation.schemaId);

      remainingSeconds = schemaDetails.maxTime * 60;

      // Save initial remaining time
      task.remainingTimeInSec = remainingSeconds;
      await task.save();
    }

    /* ---------------------------------------------------- */
    /* 3️⃣ GET CURRENT PDF                                  */
    /* ---------------------------------------------------- */

    const assignedPdfs = await BookletAnswerPdf.find({
      bookletTaskId: task._id,
    }).sort({ assignedDate: 1 });

    if (!assignedPdfs.length) {
      return res.status(404).json({
        message: "No PDFs assigned to this task",
      });
    }

    const currentPdf = assignedPdfs[task.currentFileIndex - 1];

    if (!currentPdf) {
      return res.status(404).json({
        message: "No PDF found at current index",
      });
    }

    /* ---------------------------------------------------- */
    /* 4️⃣ GET SCHEMA DETAILS                               */
    /* ---------------------------------------------------- */

    const subject = await Subject.findOne({
      code: task.subjectCode,
    });

    const schemaRelation = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });

    const schemaDetails = await Schema.findById(schemaRelation.schemaId);

    /* ---------------------------------------------------- */
    /* 5️⃣ EXTRACTED PATH                                   */
    /* ---------------------------------------------------- */

    const bookletName = currentPdf.answerPdfName.replace(".pdf", "");

    const extractedBookletPath = `processedFolder/${task.subjectCode}/bookletWiseExtracted/${bookletName}`;
    const questionImagesFolderUrl = `processedFolder/${task.subjectCode}/bookletWiseExtracted/${bookletName}`;

    /* ---------------------------------------------------- */
    /* 6️⃣ FETCH IMAGES                                     */
    /* ---------------------------------------------------- */

    const answerPdfImages = await BookletAnswerPdfImage.find({
      bookletAnswerPdfId: currentPdf._id,
    }).sort({ page: 1 });

    /* ---------------------------------------------------- */
    /* 7️⃣ UPDATE STATUS TO PROGRESS                        */
    /* ---------------------------------------------------- */

    if (currentPdf.status === "false") {
      currentPdf.status = "progress";
      await currentPdf.save();
    }

    /* ---------------------------------------------------- */
    /* ✅ FINAL RESPONSE                                     */
    /* ---------------------------------------------------- */

    return res.status(200).json({
      task: taskWithUsername,
      evaluatorId: task.evaluatorId || null,
      remainingSeconds,
      answerPdfDetails: currentPdf,
      schemaDetails,
      extractedBookletPath,
      questionImagesFolderUrl,
      answerPdfImages,
      courseSchemaRelation: schemaRelation,
    });
  } catch (error) {
    console.error("❌ Error in getBookletTaskById:", error);
    return res.status(500).json({
      message: "Failed to fetch booklet task",
      error: error.message,
    });
  }
};

const getQAAnswerPdfImages = async (req, res) => {
  const { qaAnswerPdfId } = req.params;
  console.log("Fetching images for QA Answer PDF ID:", qaAnswerPdfId);
  console.log("typeof:", typeof qaAnswerPdfId);

  try {
    if (!isValidObjectId(qaAnswerPdfId)) {
      return res.status(400).json({
        message: "Invalid qaAnswerPdfId.",
      });
    }

    /* ---------------------------------------------------- */
    /* FETCH QA ANSWER PDF                                  */
    /* ---------------------------------------------------- */

    const qaAnswerPdf =
      await QABookletAnswerPdf.findById(
        qaAnswerPdfId
      );

    if (!qaAnswerPdf) {
      return res.status(404).json({
        message: "QA Answer PDF not found.",
      });
    }

    /* ---------------------------------------------------- */
    /* FETCH QA TASK                                        */
    /* ---------------------------------------------------- */

    const qaTask =
      await QABookletTask.findById(
        qaAnswerPdf.qaTaskId
      );

    if (!qaTask) {
      return res.status(404).json({
        message: "QA Task not found.",
      });
    }

    /* ---------------------------------------------------- */
    /* FETCH SUBJECT                                        */
    /* ---------------------------------------------------- */

    const subject = await Subject.findOne({
      code: qaTask.subjectCode,
    });

    if (!subject) {
      return res.status(404).json({
        message: "Subject not found.",
      });
    }

    /* ---------------------------------------------------- */
    /* FETCH SCHEMA RELATION                                */
    /* ---------------------------------------------------- */

    const courseSchemaRel =
      await SubjectSchemaRelation.findOne({
        subjectId: subject._id,
      });

    if (!courseSchemaRel) {
      return res.status(404).json({
        message:
          "Schema relation not found.",
      });
    }

    /* ---------------------------------------------------- */
    /* FETCH SCHEMA                                         */
    /* ---------------------------------------------------- */

    const schemaDetails =
      await Schema.findById(
        courseSchemaRel.schemaId
      );

    if (!schemaDetails) {
      return res.status(404).json({
        message: "Schema not found.",
      });
    }

    /* ---------------------------------------------------- */
    /* FETCH QA IMAGES                                      */
    /* ---------------------------------------------------- */

    const visibleImages =
      await QABookletAnswerPdfImage.find(
        {
          qaBookletAnswerPdfId:
            qaAnswerPdfId,
        },
        {
          name: 1,
          status: 1,
          page: 1,
          _id: 1,
        }
      ).sort({
        page: 1,
      });

    console.log(
      "QA visibleImages",
      visibleImages
    );

    /* ---------------------------------------------------- */
    /* RESPONSE                                             */
    /* ---------------------------------------------------- */

    res.status(200).json(
      visibleImages
    );
  } catch (error) {
    console.error(
      "Error fetching QA answerPdfImages:",
      error
    );

    res.status(500).json({
      message:
        "Failed to fetch QA answerPdfImages",
      error: error.message,
    });
  }
};

const submitQABooklet = async (req, res) => {
  try {
    const { answerPdfId, userId } = req.params;

    const {
      pageResults,
      totalPages,
      passCount,
      failCount,
      submitted,
    } = req.body;

    if (!isValidObjectId(answerPdfId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid answerPdfId",
      });
    }

    if (!isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid userId",
      });
    }

    /* ------------------------------------ */
    /* FIND QA ANSWER PDF                   */
    /* ------------------------------------ */

    const qaBooklet =
      await QABookletAnswerPdf.findById(
        answerPdfId
      );

    if (!qaBooklet) {
      return res.status(404).json({
        success: false,
        message: "QA booklet not found",
      });
    }

    /* ------------------------------------ */
    /* PREVENT DUPLICATE SUBMISSION         */
    /* ------------------------------------ */

    const existingSubmission =
      await QABookletSubmission.findOne({
        bookletId: answerPdfId,
      });

    if (existingSubmission) {
      return res.status(400).json({
        success: false,
        message:
          "This QA booklet is already submitted",
      });
    }

    /* ------------------------------------ */
    /* CREATE SUBMISSION                    */
    /* ------------------------------------ */

    const submission =
      await QABookletSubmission.create({
        qaTaskId: qaBooklet.qaTaskId,
        bookletId: answerPdfId,
        userId,
        totalPages,
        passCount,
        failCount,
        submitted: submitted ?? true,
        status: "completed",
      });

    /* ------------------------------------ */
    /* STORE PAGE RESULTS                   */
    /* ------------------------------------ */

    if (
      Array.isArray(pageResults) &&
      pageResults.length
    ) {
      const pageDocs = pageResults.map(
        (page) => ({
          qaSubmissionId:
            submission._id,

          pageId: page.pageId,

          pageNumber: Number(
            page.pageNumber
          ),

          status: page.status,
        })
      );

      await QAPageResult.insertMany(
        pageDocs
      );
    }

    /* ------------------------------------ */
    /* MARK QA BOOKLET COMPLETE             */
    /* ------------------------------------ */

    qaBooklet.status = "true";

    await qaBooklet.save();

    /* ------------------------------------ */
    /* UPDATE QA TASK                       */
    /* ------------------------------------ */

    const qaTask =
      await QABookletTask.findById(
        qaBooklet.qaTaskId
      );

    if (qaTask) {
      qaTask.currentFileIndex += 1;

      const completedCount =
        await QABookletAnswerPdf.countDocuments(
          {
            qaTaskId: qaTask._id,
            status: "true",
          }
        );

      if (
        completedCount >=
        qaTask.totalBooklets
      ) {
        qaTask.status = "success";
      }

      await qaTask.save();
    }

    return res.status(200).json({
      success: true,
      message:
        "QA booklet submitted successfully",
      submissionId: submission._id,
    });
  } catch (error) {
    console.error(
      "submitQABooklet error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to submit QA booklet",
      error: error.message,
    });
  }
};

const getAllQASubmissions = async (req, res) => {
  try {
    const submissions = await QABookletSubmission.find()
      .populate({
        path: "userId",
        select: "name email",
      })
      .populate({
        path: "bookletId",
        select: "answerPdfName qaTaskId",
      })
      .sort({ createdAt: -1 })
      .lean();

    const formattedData = await Promise.all(
      submissions.map(async (submission) => {
        let subjectCode = null;

        if (submission.bookletId?.qaTaskId) {
          const qaTask = await QABookletTask.findById(
            submission.bookletId.qaTaskId
          ).select("subjectCode");
          
          subjectCode = qaTask?.subjectCode || null;
        }

        return {
          submissionId: submission._id,

          userId: submission.userId?._id,

          userName:
            submission.userId?.name || "NA",

          email:
            submission.userId?.email || "NA",

          subjectCode,

          bookletId:
            submission.bookletId?._id,

          bookletName:
            submission.bookletId
              ?.answerPdfName || "NA",

          totalPages:
            submission.totalPages,

          passCount:
            submission.passCount,

          failCount:
            submission.failCount,

          submitted:
            submission.submitted,

          status:
            submission.status,

          createdAt:
            submission.createdAt,
        };
      })
    );

    return res.status(200).json({
      success: true,
      totalSubmissions:
        formattedData.length,
      submissions: formattedData,
    });
  } catch (error) {
    console.error(
      "Error fetching QA submissions:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch QA submissions",
      error: error.message,
    });
  }
};

const getQABookletTaskById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid Task ID",
      });
    }

    /* ---------------------------------------------------- */
    /* 1️⃣ FETCH QA TASK                                    */
    /* ---------------------------------------------------- */

    const task = await QABookletTask.findById(id);

    if (!task) {
      return res.status(404).json({
        message: "QA Task not found",
      });
    }

    /* ---------------------------------------------------- */
    /* 2️⃣ FETCH USER NAME                                  */
    /* ---------------------------------------------------- */

    const user = await User.findById(task.userId).select("name");

    const taskWithUsername = {
      ...task.toObject(),
      username: user ? user.name : "NA",
    };

    /* ---------------------------------------------------- */
    /* 3️⃣ HANDLE TIMER LOGIC                               */
    /* ---------------------------------------------------- */

    let remainingSeconds = 0;

    if (!task.startTime) {
      task.startTime = new Date();
      task.lastResumedAt = new Date();
      task.status = "active";

      await task.save();
    }

    if (task.remainingTimeInSec != null) {
      const elapsed = Math.floor(
        (new Date() - task.lastResumedAt) / 1000
      );

      remainingSeconds = Math.max(
        task.remainingTimeInSec - elapsed,
        0
      );
    } else {
      const subject = await Subject.findOne({
        code: task.subjectCode,
      });

      if (!subject) {
        return res.status(404).json({
          message: "Subject not found",
        });
      }

      const schemaRelation =
        await SubjectSchemaRelation.findOne({
          subjectId: subject._id,
        });

      if (!schemaRelation) {
        return res.status(404).json({
          message: "Schema relation not found",
        });
      }

      const schemaDetails = await Schema.findById(
        schemaRelation.schemaId
      );

      if (!schemaDetails) {
        return res.status(404).json({
          message: "Schema not found",
        });
      }

      remainingSeconds = schemaDetails.maxTime * 60;

      task.remainingTimeInSec = remainingSeconds;

      await task.save();
    }

    /* ---------------------------------------------------- */
    /* 4️⃣ FETCH ASSIGNED QA PDFs                           */
    /* ---------------------------------------------------- */

    const assignedPdfs = await QABookletAnswerPdf.find({
      qaTaskId: task._id,
    }).sort({
      assignedDate: 1,
    });

    if (!assignedPdfs.length) {
      return res.status(404).json({
        message: "No PDFs assigned to this QA task",
      });
    }

    const currentPdf =
      assignedPdfs[task.currentFileIndex - 1];

    if (!currentPdf) {
      return res.status(404).json({
        message: "No PDF found at current index",
      });
    }

    /* ---------------------------------------------------- */
    /* 5️⃣ FETCH SUBJECT + SCHEMA                           */
    /* ---------------------------------------------------- */

    const subject = await Subject.findOne({
      code: task.subjectCode,
    });

    if (!subject) {
      return res.status(404).json({
        message: "Subject not found",
      });
    }

    const schemaRelation =
      await SubjectSchemaRelation.findOne({
        subjectId: subject._id,
      });

    if (!schemaRelation) {
      return res.status(404).json({
        message: "Schema relation not found",
      });
    }

    const schemaDetails = await Schema.findById(
      schemaRelation.schemaId
    );

    if (!schemaDetails) {
      return res.status(404).json({
        message: "Schema not found",
      });
    }

    /* ---------------------------------------------------- */
    /* 6️⃣ FETCH QA IMAGES                                  */
    /* ---------------------------------------------------- */

    const answerPdfImages =
      await QABookletAnswerPdfImage.find({
        qaBookletAnswerPdfId: currentPdf._id,
      }).sort({
        page: 1,
      });

    /* ---------------------------------------------------- */
    /* 7️⃣ BUILD PATHS                                      */
    /* ---------------------------------------------------- */

    const bookletName =
      currentPdf.answerPdfName.replace(
        ".pdf",
        ""
      );

    const extractedBookletPath =
      `processedFolder/${task.subjectCode}/qaBookletWiseExtracted/${bookletName}`;

    const questionImagesFolderUrl =
      `processedFolder/${task.subjectCode}/qaBookletWiseExtracted/${bookletName}`;

    /* ---------------------------------------------------- */
    /* 8️⃣ UPDATE STATUS TO PROGRESS                        */
    /* ---------------------------------------------------- */

    if (currentPdf.status === "false") {
      currentPdf.status = "progress";

      await currentPdf.save();
    }

    /* ---------------------------------------------------- */
    /* 9️⃣ FINAL RESPONSE                                   */
    /* ---------------------------------------------------- */

    return res.status(200).json({
      task: taskWithUsername,
      remainingSeconds,
      answerPdfDetails: currentPdf,
      schemaDetails,
      extractedBookletPath,
      questionImagesFolderUrl,
      answerPdfImages,
      courseSchemaRelation: schemaRelation,
    });
  } catch (error) {
    console.error(
      "❌ Error in getQABookletTaskById:",
      error
    );

    return res.status(500).json({
      message: "Failed to fetch QA task",
      error: error.message,
    });
  }
};

const getQATasksByUserId = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid User ID",
      });
    }

    /* ---------------------------------------------------- */
    /* VERIFY USER EXISTS                                   */
    /* ---------------------------------------------------- */

    const user = await User.findById(userId).select("name");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    /* ---------------------------------------------------- */
    /* FETCH ALL QA TASKS                                   */
    /* ---------------------------------------------------- */

    const tasks = await QABookletTask.find({
      userId,
    })
      .sort({ createdAt: -1 })
      .lean();

    if (!tasks.length) {
      return res.status(200).json({
        success: true,
        totalTasks: 0,
        tasks: [],
      });
    }

    /* ---------------------------------------------------- */
    /* ADD COUNTS FOR EACH TASK                             */
    /* ---------------------------------------------------- */

    const formattedTasks = await Promise.all(
      tasks.map(async (task) => {
        const totalAssigned =
          await QABookletAnswerPdf.countDocuments({
            qaTaskId: task._id,
          });

        const completed =
          await QABookletAnswerPdf.countDocuments({
            qaTaskId: task._id,
            status: "true",
          });

        const pending =
          await QABookletAnswerPdf.countDocuments({
            qaTaskId: task._id,
            status: {
              $in: ["false", "progress"],
            },
          });

        return {
          ...task,
          username: user.name,
          totalAssigned,
          completed,
          pending,
        };
      })
    );

    /* ---------------------------------------------------- */
    /* RESPONSE                                             */
    /* ---------------------------------------------------- */

    return res.status(200).json({
      success: true,
      totalTasks: formattedTasks.length,
      tasks: formattedTasks,
    });
  } catch (error) {
    console.error(
      "❌ Error in getQATasksByUserId:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch QA tasks",
      error: error.message,
    });
  }
};

const getBookletTasksByUser = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!userId) {
      return res.status(400).json({ message: "userId is required" });
    }

    const tasks = await BookletTask.find({
      userId,
    })
      .sort({ createdAt: -1 })
      .lean();

    if (!tasks.length) {
      return res.status(200).json([]);
    }

    // Optional: add completed & pending counts
    const enrichedTasks = await Promise.all(
      tasks.map(async (task) => {
        const completed = await BookletAnswerPdf.countDocuments({
          bookletTaskId: task._id,
          status: "true",
        });

        const pending = await BookletAnswerPdf.countDocuments({
          bookletTaskId: task._id,
          status: { $in: ["false", "progress"] },
        });

        return {
          ...task,
          taskType: "booklet",
          completedBooklets: completed,
          pendingBooklets: pending,
        };
      }),
    );

    return res.status(200).json(enrichedTasks);
  } catch (error) {
    console.error("Error fetching booklet tasks:", error);
    return res.status(500).json({
      message: "Failed to fetch booklet tasks",
      error: error.message,
    });
  }
};

const startBookletTask = async (req, res) => {
  try {
    const { taskId } = req.params;

    if (!taskId) {
      return res.status(400).json({ message: "taskId is required" });
    }

    const task = await BookletTask.findById(taskId);

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    if (task.status === "success") {
      return res.status(400).json({
        message: "Task already completed",
      });
    }

    // If first time start
    if (!task.startTime) {
      task.startTime = new Date();
    }

    task.status = "active";
    task.lastResumedAt = new Date();

    await task.save();

    return res.status(200).json({
      message: "Task started successfully",
      taskId: task._id,
      status: task.status,
    });
  } catch (error) {
    console.error("Error starting booklet task:", error);
    return res.status(500).json({
      message: "Failed to start booklet task",
      error: error.message,
    });
  }
};

const completeBookletWise = async (req, res) => {
  try {
    const { answerPdfId, userId } = req.params;
    const { submitted } = req.body;

    if (!isValidObjectId(answerPdfId)) {
      return res.status(400).json({ message: "Invalid answerPdfId" });
    }

    /* ===================================================== */
    /* 1️⃣ FETCH BOOKLET PDF + TASK                         */
    /* ===================================================== */

    const pdf = await BookletAnswerPdf.findById(answerPdfId);
    if (!pdf) {
      return res.status(404).json({ message: "PDF not found" });
    }

    const task = await BookletTask.findById(pdf.bookletTaskId);
    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    const subjectCode = task.subjectCode;

    /* ===================================================== */
    /* 2️⃣ SCHEMA + EFFICIENCY CALCULATION                  */
    /* ===================================================== */

    const subject = await Subject.findOne({ code: subjectCode });
    if (!subject) {
      return res.status(404).json({ message: "Subject not found" });
    }

    const schemaRelation = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });
    if (!schemaRelation) {
      return res.status(404).json({ message: "Schema relation not found" });
    }

    const schemaDoc = await Schema.findById(schemaRelation.schemaId);

    const minTime = Number(schemaDoc?.minTime);
    const maxTime = Number(schemaDoc?.maxTime);
    const submittedTime = Number(submitted);
    7;
    if (
      !Number.isFinite(minTime) ||
      !Number.isFinite(maxTime) ||
      !Number.isFinite(submittedTime)
    ) {
      return res.status(400).json({ message: "Invalid timing values" });
    }

    if (maxTime <= minTime) {
      return res.status(400).json({
        message: "Schema config error: maxTime must be greater than minTime",
      });
    }

    const effectiveTime = Math.max(minTime, submittedTime);

    const efficiency = Math.round(
      ((maxTime - effectiveTime) / (maxTime - minTime)) * 100,
    );

    if (Number.isFinite(efficiency)) {
      await User.updateOne({ _id: userId }, { $push: { efficiency } });
    }

    /* ===================================================== */
    /* 3️⃣ SYNC BOOKLET ANNOTATIONS + MARKS                 */
    /* ===================================================== */

    const folderPath = path.join(
      "BookletAnnotations",
      String(userId),
      String(answerPdfId),
    );

    if (!fs.existsSync(folderPath)) {
      return res.status(400).json({
        message: "Annotations folder not found",
      });
    }

    /* ---------------- ICONS SYNC ---------------- */

    const pageFiles = fs
      .readdirSync(folderPath)
      .filter((file) => file.startsWith("page_") && file.endsWith(".json"));

    let iconBulkOps = [];

    for (const file of pageFiles) {
      const pageNumber = Number(file.replace("page_", "").replace(".json", ""));

      const filePath = path.join(folderPath, file);

      let jsonData;
      try {
        jsonData = JSON.parse(fs.readFileSync(filePath, "utf8"));
      } catch {
        continue;
      }

      const annotations = jsonData.annotations || [];

      for (const a of annotations) {
        if (!a.id) continue;

        iconBulkOps.push({
          updateOne: {
            filter: { annotationId: a.id },
            update: {
              $set: {
                annotationId: a.id,
                bookletAnswerPdfImageId: a.bookletAnswerPdfImageId,
                iconUrl: a.iconUrl,
                question: a.question,
                timeStamps: a.timeStamps,
                x: String(a.x),
                y: String(a.y),
                width: String(a.width),
                height: String(a.height),
                mark: String(a.mark),
                comment: a.comment ?? "",
                bookletAnswerPdfId: answerPdfId,
                page: pageNumber,
              },
            },
            upsert: true,
          },
        });
      }
    }

    if (iconBulkOps.length > 0) {
      await BookletIcon.bulkWrite(iconBulkOps);
    }

    /* ---------------- MARKS SYNC ---------------- */

    const marksFile = path.join(folderPath, "marks.json");

    if (fs.existsSync(marksFile)) {
      let marksJSON;
      try {
        marksJSON = JSON.parse(fs.readFileSync(marksFile, "utf8"));
      } catch {
        marksJSON = null;
      }

      if (marksJSON) {
        const marksArray = marksJSON.marks || [];
        let marksBulkOps = [];

        for (const m of marksArray) {
          if (!m.question || m.allottedMarks === undefined) continue;

          marksBulkOps.push({
            updateOne: {
              filter: {
                bookletAnswerPdfId: answerPdfId,
                questionLabel: m.question,
              },
              update: {
                $set: {
                  bookletAnswerPdfId: answerPdfId,
                  questionLabel: m.question,
                  allottedMarks: Number(m.allottedMarks),
                  timerStamps: m.timeStamps ?? "",
                  isMarked: Boolean(m.synced ?? false),
                  evaluatedBy: userId,
                },
              },
              upsert: true,
            },
          });
        }

        if (marksBulkOps.length > 0) {
          await BookletMarks.bulkWrite(marksBulkOps);
        }
      }
    }

    /* ===================================================== */
    /* 4️⃣ UPDATE PDF STATUS                                */
    /* ===================================================== */

    pdf.status = "true";
    pdf.evaluatedAt = new Date();
    await pdf.save();

    /* ===================================================== */
    /* 5️⃣ UPDATE SUBJECT FOLDER COUNTS                     */
    /* ===================================================== */

    await SubjectFolderModel.updateOne(
      { folderName: subjectCode },
      {
        $inc: {
          evaluated: 1,
          evaluation_pending: -1,
          allocated: -1,
        },
      },
    );

    /* ===================================================== */
    /* 6️⃣ TASK PROGRESSION                                 */
    /* ===================================================== */

    const pending = await BookletAnswerPdf.countDocuments({
      bookletTaskId: task._id,
      status: { $ne: "true" },
    });

    if (pending === 0) {
      task.status = "success";
    } else {
      task.currentFileIndex += 1;
      task.status = "active";
    }

    await task.save();

    // const evaluator = await User.findById(userId).select("deputyHead");
    // console.log("evaluator", evaluator);
    // const deputyHeadId = evaluator?.deputyHead;

    // if (!deputyHeadId) {
    //   console.log("⚠ No deputy head assigned");
    // } else {
    //   const session = await mongoose.startSession();

    //   try {
    //     await session.startTransaction();

    //     await reassignBookletsCore({
    //       fromTaskId: task._id,
    //       toUserId: deputyHeadId,
    //       transferCount: task.totalBooklets,
    //       reassignedBy: userId,
    //       taskType: "booklet",
    //       evaluatorId: userId,
    //       forceNewTask: true,
    //       session,
    //     });

    //     await session.commitTransaction();
    //   } catch (error) {
    //     await session.abortTransaction();
    //     await session.endSession();
    //     console.error("Deputy head reassignment failed:", error);
    //   }
    // }

    return res.status(200).json({
      success: true,
      message:
        pending === 0
          ? "All booklets completed. Task finished."
          : "Booklet submitted. Moving to next booklet.",
      taskCompleted: pending === 0,
      nextFileIndex: task.currentFileIndex,
    });
  } catch (error) {
    console.error("❌ Error in completeBookletWise:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const rejectBookletWise = async (req, res) => {
  const { answerPdfId } = req.params;
  const { reason } = req.body;

  await BookletAnswerPdf.findByIdAndUpdate(answerPdfId, {
    status: "reject",
    rejectionReason: reason,
    rejectedAt: new Date(),
  });

  return res.status(200).json({
    message: "Booklet rejected",
  });
};

// const reassignPendingBooklets = async (req, res) => {
//   const { fromTaskId, toUserId, transferCount, reassignedBy } = req.body;

//   console.log("Reassignment request:", req.body);

//   const session = await mongoose.startSession();

//   try {
//     session.startTransaction();

//     if (!fromTaskId || !toUserId || !transferCount || transferCount <= 0) {
//       return res.status(400).json({ message: "Invalid payload" });
//     }

//     // 🔹 SOURCE TASK
//     const fromTask = await Task.findById(fromTaskId).session(session);

//     if (!fromTask) {
//       return res.status(404).json({ message: "Source task not found" });
//     }

//     // 🔒 RULE 1: Task must be inactive or active
//     if (!["inactive", "active"].includes(fromTask.status)) {
//       return res.status(400).json({
//         message: "Completed task booklets cannot be reassigned",
//       });
//     }
//     console.log("questiondefid:", fromTask.questiondefinitionId);

//     // 🔹 TARGET TASK (same subjectCode)
//     let toTask = await Task.findOne({
//       userId: toUserId,
//       subjectCode: fromTask.subjectCode,
//       questiondefinitionId: fromTask.questiondefinitionId,
//       status: { $ne: "success" },
//     }).session(session);

//     if (!toTask) {
//       toTask = new Task({
//         subjectCode: fromTask.subjectCode,
//         questiondefinitionId: fromTask.questiondefinitionId,
//         userId: toUserId,
//         totalBooklets: 0,
//         status: "inactive",
//         currentFileIndex: 1,
//       });
//       await toTask.save({ session });
//     }

//     if (toUserId.role === "reviewer") {
//       // ← here toUserId is the populated user

//       // extract the real ID

//       let toTask = await Task.findOne({
//         userId: toUserId,
//         subjectCode: fromTask.subjectCode,
//         questiondefinitionId: fromTask.questiondefinitionId,
//       }).session(session);

//       if (!toTask) {
//         toTask = new Task({
//           subjectCode: fromTask.subjectCode,
//           userId: reviewerId,
//           questiondefinitionId: fromTask.questiondefinitionId, // critical
//           totalBooklets: 0,
//           status: "inactive",
//           currentFileIndex: 1,
//         });

//         await toTask.save({ session });
//       }
//     }

//     // 🔹 FETCH ONLY PENDING (status:false) PDFs
//     const pendingPdfs = await AnswerPdf.find({
//       taskId: fromTask._id,
//       status: { $in: ["false", "progress"] },
//     })
//       .limit(Number(transferCount))
//       .session(session);

//     console.log("pending pdfs", pendingPdfs.length);

//     if (pendingPdfs.length < transferCount) {
//       return res.status(400).json({
//         message: "Not enough pending booklets to reassign",
//       });
//     }

//     const transferredPdfNames = [];

//     // 🔁 MOVE BOOKLETS
//     for (const pdf of pendingPdfs) {
//       pdf.taskId = toTask._id;
//       pdf.assignedDate = new Date();
//       await pdf.save({ session });

//       transferredPdfNames.push(pdf.answerPdfName);
//     }

//     // 🔢 UPDATE COUNTS
//     fromTask.totalBooklets -= pendingPdfs.length;
//     toTask.totalBooklets += pendingPdfs.length;

//     await fromTask.save({ session });
//     await toTask.save({ session });

//     // 🧾 LOG HISTORY
//     await BookletReassignment.create(
//       [
//         {
//           subjectCode: fromTask.subjectCode,
//           fromUserId: fromTask.userId,
//           toUserId,
//           fromTaskId: fromTask._id,
//           toTaskId: toTask._id,
//           transferredCount: pendingPdfs.length,
//           transferredPdfNames,
//           reassignedBy,
//         },
//       ],
//       { session },
//     );

//     await session.commitTransaction();
//     session.endSession();

//     return res.status(200).json({
//       success: true,
//       message: `${pendingPdfs.length} pending booklets reassigned successfully`,
//       transferredPdfNames,
//     });
//   } catch (error) {
//     await session.abortTransaction();
//     session.endSession();

//     console.error("Reassignment failed:", error);
//     return res.status(500).json({
//       message: "Failed to reassign booklets",
//     });
//   }
// };

const reassignCompletedBooklets = async (req, res) => {
  const {
    fromTaskId,
    toUserId,
    transferCount,
    reassignedBy,
    taskType = "question",
  } = req.body;

  if (
    !fromTaskId ||
    !toUserId ||
    !transferCount ||
    Number(transferCount) <= 0
  ) {
    return res.status(400).json({
      message:
        "Invalid payload: fromTaskId, toUserId, transferCount required",
    });
  }

  console.log("==============================================");
  console.log("🔄 REASSIGNMENT REQUEST");
  console.log("==============================================");
  console.log("Request body:", req.body);

  const session = await mongoose.startSession();

  try {
    await session.startTransaction();

    const isBooklet = taskType === "booklet";

    /* --------------------------------------------------- */
    /* 🔹 LOAD SOURCE TASK                                  */
    /* --------------------------------------------------- */

    const TaskModel = isBooklet ? BookletTask : Task;
    const PdfModel = isBooklet ? BookletAnswerPdf : AnswerPdf;

    const fromTask = await TaskModel.findById(fromTaskId).session(session);

    if (!fromTask) {
      throw new Error("Source task not found");
    }

    console.log(
      "Source Task:",
      fromTask._id.toString()
    );

    console.log(
      "Source User:",
      fromTask.userId?.toString()
    );

    console.log(
      "Task Type:",
      taskType
    );

    /* --------------------------------------------------- */
    /* 🔹 LOAD TARGET USER                                  */
    /* --------------------------------------------------- */

    const toUser = await User.findById(toUserId).session(session);

    if (!toUser) {
      throw new Error("Target user not found");
    }

    const isEvaluator = toUser.role === "evaluator";
    const isReviewer = toUser.role === "reviewer";

    if (!isEvaluator && !isReviewer) {
      throw new Error(
        "Target user must be evaluator or reviewer"
      );
    }

    console.log(
      "Target User:",
      toUser._id.toString()
    );

    console.log(
      "Target Role:",
      toUser.role
    );

    /* --------------------------------------------------- */
    /* 🔹 TASK STATUS VALIDATION                            */
    /* --------------------------------------------------- */

    if (isEvaluator) {
      if (!["inactive", "active"].includes(fromTask.status)) {
        throw new Error(
          "Evaluators can only receive from active or inactive tasks",
        );
      }
    }

    if (isReviewer) {
      if (fromTask.status !== "success") {
        throw new Error(
          "Reviewers can only receive from completed tasks"
        );
      }
    }

    /* --------------------------------------------------- */
    /* 🔹 FIND / CREATE TARGET TASK                         */
    /* --------------------------------------------------- */

    let toTask;

    if (isBooklet) {
      /* ================================================= */
      /* 🔹 BOOKLET-WISE TARGET TASK                       */
      /* ================================================= */

      toTask = await BookletTask.findOne({
        userId: toUser._id,
        subjectCode: fromTask.subjectCode,
      }).session(session);

      if (!toTask) {
        toTask = new BookletTask({
          subjectCode: fromTask.subjectCode,
          userId: toUser._id,

          // Existing booklet-wise behavior
          evaluatorId: isReviewer
            ? fromTask.userId
            : null,

          totalBooklets: 0,
          status: "inactive",
          currentFileIndex: 1,
        });

        await toTask.save({ session });

        console.log(
          "✅ New booklet task created:",
          toTask._id.toString(),
        );
      }

    } else {
      /* ================================================= */
      /* 🔹 QUESTION-WISE TARGET TASK                      */
      /* ================================================= */

      toTask = await Task.findOne({
        userId: toUser._id,
        subjectCode: fromTask.subjectCode,
        questiondefinitionId: fromTask.questiondefinitionId,
      }).session(session);

      if (!toTask) {
        /* ----------------------------------------------- */
        /* 🔹 CREATE QUESTION-WISE TARGET TASK             */
        /* ----------------------------------------------- */

        toTask = new Task({
          subjectCode: fromTask.subjectCode,
          userId: toUser._id,

          questiondefinitionId:
            fromTask.questiondefinitionId,

          /*
           * IMPORTANT:
           * When evaluator -> reviewer,
           * store the original evaluator ID.
           */
          evaluatorId: isReviewer
            ? fromTask.userId
            : null,

          totalBooklets: 0,
          status: "inactive",
          currentFileIndex: 1,
        });

        await toTask.save({ session });

        console.log(
          "✅ New question-wise task created:",
          toTask._id.toString(),
        );

        if (isReviewer) {
          console.log(
            "👤 Original evaluator stored:",
            fromTask.userId?.toString(),
          );
        }

      } else {
        /* ----------------------------------------------- */
        /* 🔹 EXISTING QUESTION-WISE TARGET TASK           */
        /* ----------------------------------------------- */

        if (isReviewer) {
          /*
           * IMPORTANT:
           * The target task may already exist.
           *
           * Therefore we MUST update evaluatorId here too.
           */
          toTask.evaluatorId = fromTask.userId;

          await toTask.save({ session });

          console.log(
            "✅ Existing question-wise reviewer task updated",
          );

          console.log(
            "👤 Original evaluator stored:",
            fromTask.userId?.toString(),
          );
        }
      }
    }

    /* --------------------------------------------------- */
    /* 🔹 STATUS FILTER                                     */
    /* --------------------------------------------------- */

    const statusFilter = isReviewer
      ? ["true"]
      : ["false", "progress"];

    const query = isBooklet
      ? {
          bookletTaskId: fromTask._id,
          status: { $in: statusFilter },
        }
      : {
          taskId: fromTask._id,
          questiondefinitionId:
            fromTask.questiondefinitionId,
          status: { $in: statusFilter },
        };

    console.log(
      "PDF Query:",
      query
    );

    /* --------------------------------------------------- */
    /* 🔹 FIND PDFs TO TRANSFER                             */
    /* --------------------------------------------------- */

    const pdfsToTransfer = await PdfModel.find(query)
      .limit(Number(transferCount))
      .session(session);

    console.log(
      `📦 PDFs found for transfer: ${pdfsToTransfer.length}`,
    );

    if (
      pdfsToTransfer.length <
      Number(transferCount)
    ) {
      throw new Error(
        `Not enough booklets available. Found: ${pdfsToTransfer.length}`,
      );
    }

    /* --------------------------------------------------- */
    /* 🔹 TRANSFER PDFs                                     */
    /* --------------------------------------------------- */

    const transferredPdfNames = [];

    for (const pdf of pdfsToTransfer) {
      const oldStatus = pdf.status;

      console.log("----------------------------------------------");
      console.log(
        "Processing PDF:",
        pdf._id.toString()
      );

      console.log(
        "PDF Name:",
        pdf.answerPdfName
      );

      console.log(
        "Old PDF Status:",
        oldStatus
      );

      /* ------------------------------------------------- */
      /* 🔹 REVIEWER PARENT PDF STATUS                      */
      /* ------------------------------------------------- */

      if (isReviewer) {
        pdf.status = "progress";
      }

      /* ------------------------------------------------- */
      /* 🔹 MOVE PDF TO TARGET TASK                         */
      /* ------------------------------------------------- */

      if (isBooklet) {
        pdf.bookletTaskId = toTask._id;
      } else {
        pdf.taskId = toTask._id;
      }

      pdf.assignedDate = new Date();

      await pdf.save({ session });

      console.log(
        "New PDF Status:",
        pdf.status
      );

      console.log(
        "Assigned To Task:",
        isBooklet
          ? pdf.bookletTaskId?.toString()
          : pdf.taskId?.toString(),
      );

      transferredPdfNames.push({
        name: pdf.answerPdfName,
        previousStatus: oldStatus,
        newStatus: pdf.status,
      });

      /* ================================================= */
      /* 🔹 BOOKLET-WISE FLOW                              */
      /* ================================================= */

      if (taskType === "booklet") {
        const targetFolder = path.join(
          "bookletAnnotations",
          String(toUserId),
          String(pdf._id),
        );

        console.log(
          "📁 Creating fresh booklet folder:",
          targetFolder,
        );

        // Remove old folder if already exists
        if (fs.existsSync(targetFolder)) {
          fs.rmSync(targetFolder, {
            recursive: true,
            force: true,
          });

          console.log(
            "🗑️ Old reassigned booklet folder deleted"
          );
        }

        // Create fresh empty folder
        fs.mkdirSync(targetFolder, {
          recursive: true,
        });

        console.log(
          "✅ Fresh booklet folder created"
        );

        // Create blank marks.json
        fs.writeFileSync(
          path.join(
            targetFolder,
            "marks.json"
          ),
          JSON.stringify(
            { marks: [] },
            null,
            2
          )
        );

        // Create blank marksData.json
        fs.writeFileSync(
          path.join(
            targetFolder,
            "marksData.json"
          ),
          JSON.stringify(
            { marks: [] },
            null,
            2
          )
        );

        console.log(
          "✅ Blank marks files created"
        );

        /* --------------------------------------------- */
        /* 🔹 BOOKLET-WISE PAGE STATUS RESET              */
        /* --------------------------------------------- */

        await BookletAnswerPdfImage.updateMany(
          {
            bookletAnswerPdfId: pdf._id,
          },
          {
            $set: {
              status: "notVisited",
              updatedAt: new Date(),
            },
          },
          { session },
        );

        console.log(
          "✅ Booklet-wise pages reset to notVisited"
        );
      }

      /* ================================================= */
      /* 🔹 QUESTION-WISE REVIEWER FLOW                    */
      /* ================================================= */

      else if (isReviewer) {
        console.log(
          "🔄 Question-wise reviewer reassignment detected"
        );

        console.log(
          "Resetting AnswerPdfImage statuses for PDF:",
          pdf._id.toString(),
        );

        /* --------------------------------------------- */
        /* 🔹 RESET ALL QUESTION-WISE PAGES               */
        /* --------------------------------------------- */

        const resetResult =
          await AnswerPdfImage.updateMany(
            {
              answerPdfId: pdf._id,
            },
            {
              $set: {
                status: "notVisited",
                updatedAt: new Date(),
              },
            },
            { session },
          );

        console.log(
          `✅ Question-wise pages reset: ${resetResult.modifiedCount}`,
        );
      }
    }

    /* --------------------------------------------------- */
    /* 🔹 UPDATE TASK COUNTS                               */
    /* --------------------------------------------------- */

    fromTask.totalBooklets = Math.max(
      0,
      fromTask.totalBooklets -
        pdfsToTransfer.length,
    );

    toTask.totalBooklets +=
      pdfsToTransfer.length;

    await fromTask.save({ session });
    await toTask.save({ session });

    console.log("----------------------------------------------");
    console.log(
      "📊 TASK COUNTS UPDATED"
    );

    console.log(
      "Source totalBooklets:",
      fromTask.totalBooklets
    );

    console.log(
      "Target totalBooklets:",
      toTask.totalBooklets
    );

    /* --------------------------------------------------- */
    /* 🔹 CREATE REASSIGNMENT LOG                          */
    /* --------------------------------------------------- */

    await BookletReassignment.create(
      [
        {
          subjectCode:
            fromTask.subjectCode,

          fromUserId:
            fromTask.userId,

          toUserId:
            toUser._id,

          fromTaskId:
            fromTask._id,

          toTaskId:
            toTask._id,

          transferredCount:
            pdfsToTransfer.length,

          transferredPdfNames:
            pdfsToTransfer.map(
              (p) => p.answerPdfName
            ),

          reassignedBy:
            reassignedBy || null,

          reassignedAt:
            new Date(),

          transferType: isReviewer
            ? "completed-to-review"
            : "pending-to-evaluate",

          taskType,
        },
      ],
      { session },
    );

    console.log(
      "✅ Reassignment log created"
    );

    /* --------------------------------------------------- */
    /* 🔹 COMMIT TRANSACTION                               */
    /* --------------------------------------------------- */

    await session.commitTransaction();

    console.log("==============================================");
    console.log(
      "✅ REASSIGNMENT COMPLETED"
    );
    console.log("==============================================");

    return res.status(200).json({
      success: true,

      message:
        `${pdfsToTransfer.length} booklets reassigned successfully`,

      taskType,

      transferredCount:
        pdfsToTransfer.length,

      transferredItems:
        transferredPdfNames,

      fromTaskId:
        fromTask._id.toString(),

      toTaskId:
        toTask._id.toString(),
    });

  } catch (error) {
    await session.abortTransaction();

    console.error(
      "=============================================="
    );

    console.error(
      "❌ REASSIGNMENT ERROR"
    );

    console.error(
      "=============================================="
    );

    console.error(error);

    return res.status(400).json({
      success: false,
      message:
        error.message ||
        "Reassignment failed",
    });

  } finally {
    session.endSession();
  }
};

const reassignPendingBooklets = async (req, res) => {
  const {
    fromTaskId,
    toUserId,
    transferCount,
    reassignedBy,
    taskType = "question",
    reassignType = "pending", // pending | completed
  } = req.body;

  if (
    !fromTaskId ||
    !toUserId ||
    !transferCount ||
    Number(transferCount) <= 0
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Invalid payload: fromTaskId, toUserId, transferCount required",
    });
  }

  console.log("Reassignment request:", req.body);

  const session = await mongoose.startSession();

  try {
    await session.startTransaction();

    const isBooklet = taskType === "booklet";

    /* --------------------------------------------------- */
    /* 🔹 MODELS                                           */
    /* --------------------------------------------------- */

    const TaskModel = isBooklet ? BookletTask : Task;

    const PdfModel = isBooklet
      ? BookletAnswerPdf
      : AnswerPdf;

    /* --------------------------------------------------- */
    /* 🔹 LOAD SOURCE TASK                                 */
    /* --------------------------------------------------- */

    const fromTask = await TaskModel.findById(
      fromTaskId
    ).session(session);

    if (!fromTask) {
      throw new Error("Source task not found");
    }

    /* --------------------------------------------------- */
    /* 🔹 LOAD TARGET USER                                 */
    /* --------------------------------------------------- */

    const toUser = await User.findById(
      toUserId
    ).session(session);

    if (!toUser) {
      throw new Error("Target user not found");
    }

    const isEvaluator =
      toUser.role === "evaluator";

    const isReviewer =
      toUser.role === "reviewer";

    if (!isEvaluator && !isReviewer) {
      throw new Error(
        "Target user must be evaluator or reviewer"
      );
    }

    /* --------------------------------------------------- */
    /* 🔹 VALIDATE TASK STATUS                             */
    /* --------------------------------------------------- */

    if (
      !["inactive", "active", "success"].includes(
        fromTask.status
      )
    ) {
      throw new Error(
        "Invalid source task status"
      );
    }

    /* --------------------------------------------------- */
    /* 🔹 VALIDATE REASSIGN TYPE                           */
    /* --------------------------------------------------- */

    if (
      !["pending", "completed"].includes(
        reassignType
      )
    ) {
      throw new Error(
        "Invalid reassignType"
      );
    }

    /* --------------------------------------------------- */
    /* 🔹 FIND / CREATE TARGET TASK                        */
    /* --------------------------------------------------- */

    let toTask;

    if (isBooklet) {
      toTask = await BookletTask.findOne({
        userId: toUser._id,
        subjectCode: fromTask.subjectCode,
      }).session(session);

      if (!toTask) {
        toTask = new BookletTask({
          subjectCode: fromTask.subjectCode,
          userId: toUser._id,
          evaluatorId: isReviewer
            ? fromTask.userId
            : null,
          totalBooklets: 0,
          status: "inactive",
          currentFileIndex: 1,
        });

        await toTask.save({ session });
      }
    } else {
      toTask = await Task.findOne({
        userId: toUser._id,
        subjectCode: fromTask.subjectCode,
        questiondefinitionId:
          fromTask.questiondefinitionId,
      }).session(session);

      if (!toTask) {
        toTask = new Task({
          subjectCode: fromTask.subjectCode,
          userId: toUser._id,
          questiondefinitionId:
            fromTask.questiondefinitionId,
          totalBooklets: 0,
          status: "inactive",
          currentFileIndex: 1,
        });

        await toTask.save({ session });
      }
    }

    /* --------------------------------------------------- */
    /* 🔹 STATUS FILTER                                    */
    /* --------------------------------------------------- */

    let statusFilter = [];

    // pending = not evaluated
    if (reassignType === "pending") {
      statusFilter = ["false", "progress"];
    }

    // completed = evaluated
    if (reassignType === "completed") {
      statusFilter = ["true"];
    }

    /* --------------------------------------------------- */
    /* 🔹 QUERY PDFs                                       */
    /* --------------------------------------------------- */

    const query = isBooklet
      ? {
          bookletTaskId: fromTask._id,
          status: {
            $in: statusFilter,
          },
        }
      : {
          taskId: fromTask._id,
          questiondefinitionId:
            fromTask.questiondefinitionId,
          status: {
            $in: statusFilter,
          },
        };

    // Get all eligible PDFs
    const eligiblePdfs = await PdfModel.find(query)
      .session(session);

    if (
      eligiblePdfs.length <
      Number(transferCount)
    ) {
      throw new Error(
        `Only ${eligiblePdfs.length} booklets available for reassignment`
      );
    }

    // Fisher-Yates Shuffle
    for (
      let i = eligiblePdfs.length - 1;
      i > 0;
      i--
    ) {
      const j = Math.floor(
        Math.random() * (i + 1)
      );
    
      [eligiblePdfs[i], eligiblePdfs[j]] = [
        eligiblePdfs[j],
        eligiblePdfs[i],
      ];
    }
    
    // Pick random booklets
    const pdfsToTransfer =
      eligiblePdfs.slice(
        0,
        Number(transferCount)
      );

    if (
      pdfsToTransfer.length <
      Number(transferCount)
    ) {
      throw new Error(
        `Only ${pdfsToTransfer.length} booklets available for reassignment`
      );
    }

    /* --------------------------------------------------- */
    /* 🔹 TRANSFER PDFs                                    */
    /* --------------------------------------------------- */

    const transferredPdfNames = [];

    for (const pdf of pdfsToTransfer) {
      const oldStatus = pdf.status;

      /* --------------------------------------------- */
      /* Reviewer gets completed booklet               */
      /* --------------------------------------------- */

      if (
        reassignType === "completed" &&
        isReviewer
      ) {
        pdf.status = "progress";
      }

      /* --------------------------------------------- */
      /* Transfer Task                                 */
      /* --------------------------------------------- */

      if (isBooklet) {
        pdf.bookletTaskId = toTask._id;
      } else {
        pdf.taskId = toTask._id;
      }

      pdf.assignedDate = new Date();

      await pdf.save({ session });

      transferredPdfNames.push({
        name: pdf.answerPdfName,
        previousStatus: oldStatus,
        newStatus: pdf.status,
      });

      console.log(
        "Transferred PDF:",
        pdf.answerPdfName
      );

      /* --------------------------------------------- */
      /* RESET BOOKLET DATA                            */
      /* --------------------------------------------- */

      if (taskType === "booklet") {
        const targetFolder = path.join(
          "bookletAnnotations",
          String(toUserId),
          String(pdf._id)
        );

        console.log(
          "Creating fresh booklet folder:",
          targetFolder
        );

        // Remove old folder
        if (fs.existsSync(targetFolder)) {
          fs.rmSync(targetFolder, {
            recursive: true,
            force: true,
          });

          console.log(
            "🗑️ Old reassigned folder deleted"
          );
        }

        // Create fresh folder
        fs.mkdirSync(targetFolder, {
          recursive: true,
        });

        console.log(
          "✅ Fresh booklet folder created"
        );

        // Reset marks.json
        fs.writeFileSync(
          path.join(targetFolder, "marks.json"),
          JSON.stringify(
            {
              marks: [],
            },
            null,
            2
          )
        );

        // Reset marksData.json
        fs.writeFileSync(
          path.join(
            targetFolder,
            "marksData.json"
          ),
          JSON.stringify(
            {
              marks: [],
            },
            null,
            2
          )
        );

        console.log(
          "✅ Blank marks files created"
        );

        /* --------------------------------------------- */
        /* RESET PAGE STATUS                             */
        /* --------------------------------------------- */

        await BookletAnswerPdfImage.updateMany(
          {
            bookletAnswerPdfId: pdf._id,
          },
          {
            $set: {
              status: "notVisited",
              updatedAt: new Date(),
            },
          }
        );
      }
    }

    /* --------------------------------------------------- */
    /* 🔹 UPDATE COUNTS                                    */
    /* --------------------------------------------------- */

    fromTask.totalBooklets = Math.max(
      0,
      fromTask.totalBooklets -
        pdfsToTransfer.length
    );

    toTask.totalBooklets +=
      pdfsToTransfer.length;

    /* --------------------------------------------------- */
    /* 🔹 RECALCULATE CURRENT FILE INDEX                   */
    /* --------------------------------------------------- */
      
    if (isBooklet) {
      // Remaining booklets in evaluator task
      const remainingBooklets = await BookletAnswerPdf.find({
        bookletTaskId: fromTask._id,
      })
        .sort({ assignedDate: 1, _id: 1 })
        .session(session);
    
      // Find first pending booklet
      const firstPendingIndex = remainingBooklets.findIndex(
        (booklet) =>
          booklet.status === "false" ||
          booklet.status === "progress"
      );
    
      if (firstPendingIndex !== -1) {
        fromTask.currentFileIndex = firstPendingIndex + 1;
      } else {
        fromTask.currentFileIndex = 1;
      }
    }

    /* --------------------------------------------------- */
    /* 🔹 AUTO TASK STATUS UPDATE                          */
    /* --------------------------------------------------- */

    if (reassignType === "pending") {
      const remainingPending =
        await PdfModel.countDocuments(
          isBooklet
            ? {
                bookletTaskId:
                  fromTask._id,

                status: {
                  $in: [
                    "false",
                    "progress",
                  ],
                },
              }
            : {
                taskId: fromTask._id,

                questiondefinitionId:
                  fromTask.questiondefinitionId,

                status: {
                  $in: [
                    "false",
                    "progress",
                  ],
                },
              }
        ).session(session);

      console.log(
        "Remaining Pending:",
        remainingPending
      );

      // if no pending left then success
      if (remainingPending === 0) {
        fromTask.status = "success";

        console.log
          "✅ Task status changed to success"
        
      }
       else {
        fromTask.status = "active";
      }
    }

    /* --------------------------------------------------- */
    /* 🔹 ACTIVATE TARGET TASK                             */
    /* --------------------------------------------------- */

    if (toTask.status === "inactive") {
      toTask.status = "active";
    }

    await fromTask.save({ session });

    await toTask.save({ session });

    /* --------------------------------------------------- */
    /* 🔹 LOG                                              */
    /* --------------------------------------------------- */

    await BookletReassignment.create(
      [
        {
          subjectCode:
            fromTask.subjectCode,

          fromUserId:
            fromTask.userId,

          toUserId: toUser._id,

          fromTaskId: fromTask._id,

          toTaskId: toTask._id,

          transferredCount:
            pdfsToTransfer.length,

          transferredPdfNames:
            pdfsToTransfer.map(
              (p) => p.answerPdfName
            ),

          reassignedBy:
            reassignedBy || null,

          reassignedAt: new Date(),

          transferType:
            reassignType ===
            "completed"
              ? "completed-reassigned"
              : "pending-reassigned",

          taskType,
        },
      ],
      { session }
    );

    /* --------------------------------------------------- */
    /* 🔹 COMMIT                                           */
    /* --------------------------------------------------- */

    await session.commitTransaction();

    return res.status(200).json({
      success: true,

      message: `${pdfsToTransfer.length} booklets reassigned successfully`,

      taskType,

      reassignType,

      transferredCount:
        pdfsToTransfer.length,

      transferredItems:
        transferredPdfNames,

      fromTaskStatus:
        fromTask.status,

      fromTaskId:
        fromTask._id.toString(),

      toTaskId:
        toTask._id.toString(),
    });
  }
   catch (error) {
    await session.abortTransaction();

    console.error(
      "Reassignment error:",
      error
    );

    return res.status(400).json({
      success: false,

      message:
        error.message ||
        "Reassignment failed",
    });
  } finally {
    session.endSession();
  }
};

const reassignBooklets = async (req, res) => {
  const { fromUserId, toUserId, subjectCode, transferCount, reassignedBy } =
    req.body;

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    if (
      !fromUserId ||
      !toUserId ||
      !subjectCode ||
      !transferCount ||
      transferCount <= 0
    ) {
      return res.status(400).json({ message: "Invalid payload" });
    }

    // 🔹 Find source task
    const fromTask = await Task.findOne({
      userId: fromUserId,
      subjectCode,
      status: { $ne: "success" },
    }).session(session);

    if (!fromTask) {
      return res.status(404).json({
        message: "Source task not found",
      });
    }

    // 🔹 Get uncompleted PDFs from source user
    const sourcePdfs = await AnswerPdf.find({
      taskId: fromTask._id,
      status: "false",
    })
      .limit(Number(transferCount))
      .session(session);

    if (sourcePdfs.length < transferCount) {
      return res.status(400).json({
        message: "Not enough pending booklets to transfer",
      });
    }

    // 🔹 Find / create target task
    let toTask = await Task.findOne({
      userId: toUserId,
      subjectCode,
    }).session(session);

    if (!toTask) {
      toTask = new Task({
        subjectCode,
        userId: toUserId,
        totalBooklets: 0,
        status: "inactive",
        currentFileIndex: 1,
      });
      await toTask.save({ session });
    }

    const transferredPdfNames = [];

    // 🔹 Move PDFs
    for (const pdf of sourcePdfs) {
      pdf.taskId = toTask._id;
      pdf.assignedDate = new Date();
      await pdf.save({ session });

      transferredPdfNames.push(pdf.answerPdfName);
    }

    // 🔹 Update booklet counts
    fromTask.totalBooklets -= sourcePdfs.length;
    toTask.totalBooklets += sourcePdfs.length;

    await fromTask.save({ session });
    await toTask.save({ session });

    // 🔹 Insert reassignment log
    await BookletReassignment.create(
      [
        {
          subjectCode,
          fromUserId,
          toUserId,
          fromTaskId: fromTask._id,
          toTaskId: toTask._id,
          transferredCount: sourcePdfs.length,
          transferredPdfNames,
          reassignedBy,
        },
      ],
      { session },
    );

    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      success: true,
      message: `${sourcePdfs.length} booklets reassigned successfully`,
      transferredPdfNames,
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();

    console.error("Reassignment error:", error);
    return res.status(500).json({
      message: "Failed to reassign booklets",
    });
  }
};

const editTaskHandler = async (req, res) => {
  const { taskId } = req.params;

  if (!isValidObjectId(taskId)) {
    return res.status(400).json({ message: "Invalid taskId" });
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    // 1️⃣ Fetch task
    const task = await Task.findById(taskId).session(session);
    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    // 2️⃣ Frontend sends FULL task payload → derive intent
    const newTotal = Number(req.body.totalBooklets);
    const oldTotal = task.totalBooklets;

    if (!newTotal || newTotal <= 0) {
      return res.status(400).json({
        message: "totalBooklets must be greater than 0",
      });
    }

    const diff = newTotal - oldTotal;
    let allocate = 0;
    let unallocate = 0;

    if (diff > 0) allocate = diff;
    if (diff < 0) unallocate = Math.abs(diff);

    /* =====================================================
       🔻 UN-ALLOCATE BOOKLETS
    ===================================================== */
    if (unallocate > 0) {
      // Only pending / progress booklets can be removed
      const removable = await AnswerPdf.find({
        taskId,
        status: { $in: ["false", "progress"] },
      })
        .limit(unallocate)
        .session(session);

      if (removable.length < unallocate) {
        return res.status(400).json({
          message: "Not enough pending/progress booklets to unallocate",
        });
      }

      const removeIds = removable.map((b) => b._id);

      // Delete AnswerPdf entries
      await AnswerPdf.deleteMany({ _id: { $in: removeIds } }, { session });

      // Update task count
      task.totalBooklets -= removeIds.length;

      // 🔁 Update SubjectFolderModel counts
      await SubjectFolderModel.updateOne(
        { folderName: task.subjectCode },
        {
          $inc: {
            allocated: -removeIds.length,
            unAllocated: removeIds.length,
          },
          $set: { updatedAt: new Date() },
        },
        { session },
      );
    }

    /* =====================================================
       🔺 ALLOCATE BOOKLETS
    ===================================================== */
    if (allocate > 0) {
      const subjectFolderPath = path.join(
        __dirname,
        "processedFolder",
        task.subjectCode,
      );

      if (!fs.existsSync(subjectFolderPath)) {
        return res.status(404).json({
          message: "Processed folder not found for subject",
        });
      }

      const allPdfs = fs
        .readdirSync(subjectFolderPath)
        .filter((f) => f.endsWith(".pdf"));

      // PDFs already assigned to THIS task
      const alreadyAssigned = await AnswerPdf.find({
        taskId,
      }).distinct("answerPdfName");

      const available = allPdfs.filter((pdf) => !alreadyAssigned.includes(pdf));

      if (available.length < allocate) {
        return res.status(400).json({
          message: "Not enough unassigned PDFs available",
        });
      }

      const newAssignments = available.slice(0, allocate).map((pdf) => ({
        taskId,
        answerPdfName: pdf,
        status: "false",
        assignedDate: new Date(),
      }));

      await AnswerPdf.insertMany(newAssignments, { session });

      // Update task count
      task.totalBooklets += newAssignments.length;

      // 🔁 Update SubjectFolderModel counts
      await SubjectFolderModel.updateOne(
        { folderName: task.subjectCode },
        {
          $inc: {
            allocated: newAssignments.length,
            unAllocated: -newAssignments.length,
          },
          $set: { updatedAt: new Date() },
        },
        { session },
      );
    }

    // 3️⃣ Save task
    await task.save({ session });

    // 4️⃣ Commit transaction
    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      success: true,
      message: "Task updated successfully",
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();

    console.error("❌ Edit task error:", error);
    return res.status(500).json({
      message: "Failed to edit task",
    });
  }
};

const createScannerTask = async (req, res) => {
  try {
    const { userId, subjectCode, folderName } = req.body;

    // Prevent duplicate scanner task
    const existingTask = await ScannerTask.findOne({
      userId,
      subjectCode,
      folderName,
    });

    if (existingTask) {
      return res.status(409).json({
        message: "Scanner task already exists for this folder",
      });
    }
    const subject = await Subject.findOne({ code: subjectCode });

    if (!subject) {
      return res.status(404).json({ message: "Subject not found" });
    }

    const schemaRelation = await CourseSchemaRelation.findOne({
      subjectId: subject._id,
    });

    if (!schemaRelation) {
      return res.status(404).json({ message: "Schema relation not found" });
    }

    const schema = await Schema.findById(schemaRelation.schemaId);

    if (!schema) {
      return res.status(404).json({ message: "Schema not found" });
    }

    const templateId = schema.templateId;

    // ✅ IMPORTANT: different variable name
    const newScannerTask = new ScannerTask({
      subjectCode,
      userId,
      folderName,
      templateId,
      status: "inactive",
    });

    await newScannerTask.save();
    console.log("scannertask", newScannerTask);

    return res.status(201).json({
      message: "Scanner task created successfully",
      data: newScannerTask,
    });
  } catch (error) {
    console.error("Error creating scanner task:", error);
    return res.status(500).json({
      message: "Failed to create scanner task",
      error: error.message,
    });
  }
};

const getUserCurrentTaskStatus = async (req, res) => {
  const { userId } = req.params;

  try {
    if (!isValidObjectId(userId)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    /* --------------------------------------------------- */
    /* 🔹 USER                                             */
    /* --------------------------------------------------- */

    const user = await User.findById(userId).select("name email maxBooklets");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const responseTasks = [];

    /* --------------------------------------------------- */
    /* 🔹 QUESTION TASKS                                   */
    /* --------------------------------------------------- */

    const questionTasks = await Task.find({ userId });

    for (const task of questionTasks) {
      const subject = await Subject.findOne({ code: task.subjectCode });

      const schemaRelation = subject
        ? await SubjectSchemaRelation.findOne({
            subjectId: subject._id,
          })
        : null;

      const totalBooklets = task.totalBooklets;

      const completedBooklets = await AnswerPdf.countDocuments({
        taskId: task._id,
        questiondefinitionId: task.questiondefinitionId,
        status: "true",
      });

      const pendingBooklets = await AnswerPdf.countDocuments({
        taskId: task._id,
        questiondefinitionId: task.questiondefinitionId,
        $or: [{ status: "false" }, { status: "progress" }],
      });

      const latestAssignment = await AnswerPdf.findOne({
        taskId: task._id,
      })
        .sort({ assignedDate: -1 })
        .select("assignedDate");

      responseTasks.push({
        taskId: task._id,
        taskType: "question",

        subjectCode: task.subjectCode,
        subjectName: subject?.name || null,

        taskStatus: task.status,
        currentFileIndex: task.currentFileIndex,

        statusBreakdown: {
          completed: completedBooklets,
          progress: 0,
          pending: pendingBooklets,
        },

        schema: schemaRelation
          ? {
              schemaId: schemaRelation.schemaId,
              questionPdfPath: schemaRelation.questionPdfPath,
              answerPdfPath: schemaRelation.answerPdfPath,
              countOfQuestionImages: schemaRelation.countOfQuestionImages,
              countOfAnswerImages: schemaRelation.countOfAnswerImages,
            }
          : null,

        booklets: {
          total: totalBooklets,
          completed: completedBooklets,
          pending: pendingBooklets,
        },

        lastAssignedAt: latestAssignment?.assignedDate || null,
      });
    }

    /* --------------------------------------------------- */
    /* 🔹 BOOKLET TASKS                                    */
    /* --------------------------------------------------- */

    const bookletTasks = await BookletTask.find({ userId });

    for (const task of bookletTasks) {
      const subject = await Subject.findOne({ code: task.subjectCode });

      const schemaRelation = subject
        ? await SubjectSchemaRelation.findOne({
            subjectId: subject._id,
          })
        : null;

      const totalBooklets = task.totalBooklets;

      const completedBooklets = await BookletAnswerPdf.countDocuments({
        bookletTaskId: task._id,
        status: "true",
      });

      const pendingBooklets = await BookletAnswerPdf.countDocuments({
        bookletTaskId: task._id,
        $or: [{ status: "false" }, { status: "progress" }],
      });

      const latestAssignment = await BookletAnswerPdf.findOne({
        bookletTaskId: task._id,
      })
        .sort({ assignedDate: -1 })
        .select("assignedDate");

      responseTasks.push({
        taskId: task._id,
        taskType: "booklet",

        subjectCode: task.subjectCode,
        subjectName: subject?.name || null,

        taskStatus: task.status,
        currentFileIndex: task.currentFileIndex,

        statusBreakdown: {
          completed: completedBooklets,
          progress: 0,
          pending: pendingBooklets,
        },

        schema: schemaRelation
          ? {
              schemaId: schemaRelation.schemaId,
              questionPdfPath: schemaRelation.questionPdfPath,
              answerPdfPath: schemaRelation.answerPdfPath,
              countOfQuestionImages: schemaRelation.countOfQuestionImages,
              countOfAnswerImages: schemaRelation.countOfAnswerImages,
            }
          : null,

        booklets: {
          total: totalBooklets,
          completed: completedBooklets,
          pending: pendingBooklets,
        },

        lastAssignedAt: latestAssignment?.assignedDate || null,
      });
    }

    /* --------------------------------------------------- */
    /* ✅ FINAL RESPONSE                                   */
    /* --------------------------------------------------- */

    return res.status(200).json({
      user,
      tasks: responseTasks,
    });
  } catch (error) {
    console.error("Error fetching user task status:", error);

    return res.status(500).json({
      message: "Failed to fetch user task status",
    });
  }
};

const updateSubjectFolderStats = async ({
  subjectCode,
  TaskModel,
  PdfModel,
  isBooklet,
  allPdfs,
  session,
}) => {
  const taskIds = await TaskModel.find({ subjectCode })
    .distinct("_id")
    .session(session);

  /* ---------------- DISTINCT BOOKLET COUNTS ---------------- */

  const allocatedBooklets = (
    await PdfModel.distinct("answerPdfName", {
      ...(isBooklet
        ? { bookletTaskId: { $in: taskIds } }
        : { taskId: { $in: taskIds } }),
    }).session(session)
  ).length;

  const pendingBooklets = (
    await PdfModel.distinct("answerPdfName", {
      ...(isBooklet
        ? { bookletTaskId: { $in: taskIds } }
        : { taskId: { $in: taskIds } }),
      status: "false",
    }).session(session)
  ).length;

  const evaluatedBooklets = (
    await PdfModel.distinct("answerPdfName", {
      ...(isBooklet
        ? { bookletTaskId: { $in: taskIds } }
        : { taskId: { $in: taskIds } }),
      status: "true",
    }).session(session)
  ).length;

  const unAllocated = Math.max(0, allPdfs.length - allocatedBooklets);

  await SubjectFolderModel.findOneAndUpdate(
    { folderName: subjectCode },
    {
      $set: {
        allocated: allocatedBooklets,
        evaluation_pending: pendingBooklets,
        evaluated: evaluatedBooklets,
        unAllocated,
        updatedAt: new Date(),
      },
    },
    { session },
  );
};

const autoAssigning = async (req, res) => {
  const { subjectCode, taskType = "question", questiondefinitionId } = req.body;

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const isBooklet = taskType === "booklet";

    const TaskModel = isBooklet ? BookletTask : Task;
    const PdfModel = isBooklet ? BookletAnswerPdf : AnswerPdf;

    const backgroundJobs = [];

    /* -------------------------------------------------- */
    /* 1️⃣ SUBJECT VALIDATION */
    /* -------------------------------------------------- */

    const subject = await Subject.findOne({ code: subjectCode });

    if (!subject) {
      await session.abortTransaction();
      return res.status(404).json({
        success: false,
        message: `Subject ${subjectCode} not found`,
      });
    }

    /* -------------------------------------------------- */
    /* 2️⃣ FETCH USERS */
    /* -------------------------------------------------- */

    const users = await User.find({ subjectCode: subject._id }).lean();

    if (!users.length) {
      await session.abortTransaction();
      return res.status(404).json({
        success: false,
        message: "No evaluators available",
      });
    }

    /* -------------------------------------------------- */
    /* 3️⃣ READ PDFs */
    /* -------------------------------------------------- */

    const processedFolderPath = path.join(
      __dirname,
      "processedFolder",
      subjectCode,
    );

    const allPdfs = fs
      .readdirSync(processedFolderPath)
      .filter((f) => f.endsWith(".pdf"))
      .sort();

    /* -------------------------------------------------- */
    /* 4️⃣ FIND ALREADY ASSIGNED */
    /* -------------------------------------------------- */

    const assignedPdfs = await PdfModel.distinct("answerPdfName");

    const unallocatedPdfs = allPdfs.filter(
      (pdf) => !assignedPdfs.includes(pdf),
    );

    if (!unallocatedPdfs.length) {
      await updateSubjectFolderStats({
        subjectCode,
        TaskModel,
        PdfModel,
        isBooklet,
        allPdfs,
        session,
      });

      await session.commitTransaction();
      session.endSession();

      return res.status(200).json({
        success: true,
        message: "No unallocated PDFs available",
      });
    }

    /* -------------------------------------------------- */
    /* 5️⃣ USER CAPACITY */
    /* -------------------------------------------------- */

    const userCapacity = [];

    for (const user of users) {
      const tasks = await TaskModel.find({ userId: user._id })
        .select("_id")
        .lean();

      const taskIds = tasks.map((t) => t._id);

      let pending = 0;

      if (taskIds.length) {
        pending = (
          await PdfModel.distinct("answerPdfName", {
            ...(isBooklet
              ? { bookletTaskId: { $in: taskIds } }
              : { taskId: { $in: taskIds } }),
            status: { $ne: "true" },
          })
        ).length;
      }

      const capacity = Math.max(0, (user.maxBooklets || 0) - pending);

      userCapacity.push({
        userId: user._id,
        capacity,
      });
    }

    const availableUsers = userCapacity.filter((u) => u.capacity > 0);

    if (!availableUsers.length) {
      await updateSubjectFolderStats({
        subjectCode,
        TaskModel,
        PdfModel,
        isBooklet,
        allPdfs,
        session,
      });

      await session.commitTransaction();
      session.endSession();

      return res.status(200).json({
        success: true,
        message: "All evaluators reached max quota",
      });
    }

    /* -------------------------------------------------- */
    /* 6️⃣ PRELOAD TASKS */
    /* -------------------------------------------------- */

    const taskMap = {};

    for (const user of availableUsers) {
      let task;

      if (isBooklet) {
        task = await BookletTask.findOne({
          userId: user.userId,
          subjectCode,
        }).session(session);
      } else {
        task = await Task.findOne({
          userId: user.userId,
          subjectCode,
          questiondefinitionId,
        }).session(session);
      }

      if (!task) {
        task = new TaskModel({
          subjectCode,
          userId: user.userId,
          questiondefinitionId: isBooklet ? undefined : questiondefinitionId,
          totalBooklets: 0,
          status: "inactive",
          currentFileIndex: 1,
        });

        await task.save({ session });
      }

      taskMap[user.userId.toString()] = task;
    }

    /* -------------------------------------------------- */
    /* 7️⃣ ROUND ROBIN ASSIGNMENT */
    /* -------------------------------------------------- */

    let totalAssigned = 0;
    let userIndex = 0;

    for (const pdf of unallocatedPdfs) {
      let assigned = false;

      for (let i = 0; i < availableUsers.length; i++) {
        const user = availableUsers[userIndex % availableUsers.length];

        if (user.capacity <= 0) {
          userIndex++;
          continue;
        }

        const task = taskMap[user.userId.toString()];

        const pdfDoc = {
          answerPdfName: pdf,
          status: "false",
          assignedDate: new Date(),
        };

        if (isBooklet) {
          pdfDoc.bookletTaskId = task._id;
        } else {
          pdfDoc.taskId = task._id;
          pdfDoc.questiondefinitionId = questiondefinitionId;
        }

        const created = await PdfModel.create([pdfDoc], { session });

        task.totalBooklets += 1;
        await task.save({ session });

        user.capacity--;
        totalAssigned++;

        assigned = true;
        userIndex++;

        /* ---------- PUSH BACKGROUND JOB ---------- */

        if (!isBooklet) {
          backgroundJobs.push({
            userId: user.userId,
            subjectCode,
            questiondefinitionId,
            taskId: task._id,
          });
        }

        break;
      }

      if (!assigned) break;
    }

    /* -------------------------------------------------- */
    /* 8️⃣ UPDATE SUBJECT FOLDER */
    /* -------------------------------------------------- */

    await updateSubjectFolderStats({
      subjectCode,
      TaskModel,
      PdfModel,
      isBooklet,
      allPdfs,
      session,
    });

    await session.commitTransaction();
    session.endSession();

    /* -------------------------------------------------- */
    /* 9️⃣ START BACKGROUND WORKER */
    /* -------------------------------------------------- */

    if (!isBooklet && backgroundJobs.length) {
      setImmediate(() => {
        assigningTaskWorkers(backgroundJobs);
      });
    }

    return res.status(200).json({
      success: true,
      message: `${totalAssigned} booklets auto assigned`,
      assigned: totalAssigned,
    });
  } catch (error) {
    console.error("Auto assignment error:", error);

    await session.abortTransaction();
    session.endSession();

    return res.status(500).json({
      success: false,
      message: "Auto assignment failed",
    });
  }
};
//In taskControllers.js Add this Function

const getReviewerTask = async (req, res) => {
  const { id } = req.params;

  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid task ID." });
    }

    const task = await Task.findById(id);
    if (!task) {
      return res.status(404).json({ message: "Task not found." });
    }

    /* -------------------------------------------------------------------------- */
    /*                         🔒 REVIEWER BLOCK CHECK                            */
    /* -------------------------------------------------------------------------- */
    // const conflictingTask = await Task.findOne({
    //   _id: { $ne: task._id },
    //   subjectCode: task.subjectCode,
    //   questiondefinitionId: task.questiondefinitionId,
    //   status: { $ne: "success" },
    // });

    // if (conflictingTask) {
    //   return res.status(200).json({
    //     task,
    //     status: "active",
    //     blocked: true,
    //     message: "this booklet is not yet evaluated",
    //   });
    // }

    // ✅ Check only PDFs inside THIS reviewer task
    // const pendingInCurrentTask = await AnswerPdf.exists({
    //   taskId: task._id,
    //   status: { $in: ["false", "progress"] },
    // });

    // if (pendingInCurrentTask) {
    //   return res.status(200).json({
    //     task,
    //     status: "active",
    //     blocked: true,
    //     message: "Some booklets are not yet evaluated in this task",
    //   });
    // }

    /* -------------------------------------------------------------------------- */
    /*                            ⏱️ TASK TIMING LOGIC                             */
    /* -------------------------------------------------------------------------- */
    if (!task.startTime) {
      task.startTime = new Date();
      task.lastResumedAt = new Date();
      task.status = "active";
      await task.save();
    }

    const subject = await Subject.findOne({ code: task.subjectCode });
    if (!subject) {
      return res
        .status(404)
        .json({ message: "Subject not found (create subject)." });
    }

    const courseSchemaRel = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });
    if (!courseSchemaRel) {
      return res.status(404).json({
        message:
          "Schema not found for subject (upload master answer and master question).",
      });
    }

    const schemaDetails = await Schema.findById(courseSchemaRel.schemaId);
    if (!schemaDetails) {
      return res.status(404).json({ message: "Schema not found." });
    }

    const maxTime = schemaDetails.maxTime;

    let remainingSeconds = 0;
    if (task.status === "paused" && task.remainingTimeInSec != null) {
      remainingSeconds = task.remainingTimeInSec;
      task.lastResumedAt = new Date();
      task.status = "active";
      await task.save();
    } else if (task.status === "active" && task.lastResumedAt) {
      const elapsedSeconds = Math.floor(
        (new Date() - task.lastResumedAt) / 1000,
      );
      remainingSeconds = Math.max(
        (task.remainingTimeInSec ?? maxTime * 60) - elapsedSeconds,
        0,
      );
    } else {
      remainingSeconds = maxTime * 60;
    }

    /* -------------------------------------------------------------------------- */
    /*                             📂 FOLDER SETUP                             */
    /* -------------------------------------------------------------------------- */
    const rootFolder = path.join(__dirname, "processedFolder");
    const subjectFolder = path.join(rootFolder, task.subjectCode);

    if (!fs.existsSync(subjectFolder)) {
      return res.status(404).json({ message: "Subject folder not found." });
    }

    const extractedBookletsFolder = path.join(
      subjectFolder,
      "extractedBooklets",
    );
    if (!fs.existsSync(extractedBookletsFolder)) {
      fs.mkdirSync(extractedBookletsFolder, { recursive: true });
    }

    /* -------------------------------------------------------------------------- */
    /*                             📄 ASSIGNED PDF LOGIC                            */
    /* -------------------------------------------------------------------------- */
    const assignedPdfs = await AnswerPdf.find({ taskId: task._id });

    await AnswerPdf.updateMany(
      { taskId: task._id, status: "false" },
      { $set: { status: "progress" } },
    );

    if (!assignedPdfs.length) {
      return res
        .status(404)
        .json({ message: "No PDFs assigned to this task." });
    }

    // ✅ SORT PDFs (VERY IMPORTANT)
    const assignedPdf = await AnswerPdf.find({ taskId: task._id }).sort({
      assignedDate: 1,
    });

    // ✅ HARD VALIDATION
    if (task.currentFileIndex > assignedPdf.length) {
      console.log("⚠ Fixing currentFileIndex mismatch");

      task.currentFileIndex = assignedPdf.length === 0 ? 1 : assignedPdf.length;
      await task.save();
    }

    // ✅ EXTRA SAFETY
    if (assignedPdf.length === 0) {
      return res.status(404).json({
        message: "No PDFs assigned to this task.",
      });
    }

    const currentPdf = assignedPdfs[task.currentFileIndex - 1];
    if (!currentPdf) {
      return res
        .status(404)
        .json({ message: "No PDF found for current index." });
    }

    const pdfPath = path.join(subjectFolder, currentPdf.answerPdfName);
    if (!fs.existsSync(pdfPath)) {
      return res.status(404).json({
        message: `PDF ${currentPdf.answerPdfName} not found.`,
      });
    }

    const bookletName = path.basename(currentPdf.answerPdfName, ".pdf");
    const currentPdfFolder = path.join(extractedBookletsFolder, bookletName);

    const extractedBookletPath = `processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}`;

    const questionImagesFolderUrl = `processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}/questionImages/${task.questiondefinitionId}`;

    /* -------------------------------------------------------------------------- */
    /*                         🖼️ IMAGE EXTRACTION LOGIC                         */
    /* -------------------------------------------------------------------------- */
    let extractedImages = await AnswerPdfImage.find({
      answerPdfId: currentPdf._id,
      questiondefinitionId: task.questiondefinitionId,
    }).sort({ page: 1 });

    const questionDef = await QuestionDefinition.findById(
      task.questiondefinitionId,
    );

    const questionPages = new Set(questionDef.page);

    if (extractedImages.length === 0) {
      if (!fs.existsSync(currentPdfFolder)) {
        fs.mkdirSync(currentPdfFolder, { recursive: true });
      }

      const imageFiles = await extractImagesFromPdf(pdfPath, currentPdfFolder);

      const imageDocs = imageFiles
        .map((img) => {
          const match = img.match(/image_(\d+)\.png$/);
          if (!match) return null;
          const page = parseInt(match[1], 10);
          if (!questionPages.has(page)) return null;

          return {
            answerPdfId: currentPdf._id,
            questiondefinitionId: task.questiondefinitionId,
            name: img,
            page,
            status: "notVisited",
          };
        })
        .filter(Boolean);

      extractedImages = await AnswerPdfImage.insertMany(imageDocs);
    }

    const questionImagesFolder = path.join(
      currentPdfFolder,
      "questionImages",
      String(task.questiondefinitionId),
    );

    const relevantImages = extractedImages.filter((img) =>
      questionPages.has(img.page),
    );

    const questionImages = await extractQuestionImages(
      questionDef.coordinates,
      relevantImages,
      currentPdfFolder,
      questionImagesFolder,
    );

    const questionImagesWithUrls = questionImages.map((img) => ({
      ...img,
      url: `${questionImagesFolderUrl}/${img.image}`,
    }));

    /* -------------------------------------------------------------------------- */
    /*                         🧮 REVIEWER EXTRA DATA                            */
    /* -------------------------------------------------------------------------- */
    // ✅ LOAD FROM FILE (LATEST DATA)
    const evaluatorId = task.evaluatorId;

    const marksFilePath = path.join(
      "Annotations",
      String(evaluatorId),
      String(currentPdf._id),
      "marks.json",
    );

    let allottedMarks = 0;

    if (fs.existsSync(marksFilePath)) {
      const marksJSON = JSON.parse(fs.readFileSync(marksFilePath, "utf8"));

      const match = marksJSON.marks?.find(
        (m) =>
          String(m.questionDefinitionId) === String(task.questiondefinitionId),
      );

      allottedMarks = match?.allottedMarks || 0;
    }

    const reviewerQuestion = {
      questionDefinitionId: task.questiondefinitionId,
      question: questionDef.question || questionDef.name || "",
      allottedMarks,
      pages: questionImagesWithUrls.map((img) => ({
        page: img.page,
        image: img.image,
        url: img.url,
        type: img.type,
      })),
    };

    /* -------------------------------------------------------------------------- */
    /*                             ✅ FINAL RESPONSE                             */
    /* -------------------------------------------------------------------------- */
    return res.status(200).json({
      task,
      questionDef,
      remainingSeconds,
      answerPdfDetails: currentPdf,
      schemaDetails,
      extractedBookletPath,
      questionImagesPath: `${extractedBookletPath}/questionImages/${task.questiondefinitionId}`,
      questionImagesFolderUrl,
      questionImages: questionImagesWithUrls,

      // 🔥 REVIEWER ONLY
      reviewerQuestion,
    });
  } catch (error) {
    console.error("❌ Error fetching reviewer task:", error.message);
    console.error(error.stack);
    return res.status(500).json({
      message: "Failed to process reviewer task",
      error: error.message,
    });
  }
};

const getReviewerBookletTask = async (req, res) => {
  const { id } = req.params;

  console.log("Task Id for reviewer booklet task is this", id);

  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid task ID.",
      });
    }

    const task = await BookletTask.findById(id);

    if (!task) {
      return res.status(404).json({
        message: "Booklet task not found.",
      });
    }

    /* -------------------------------------------------------------------------- */
    /* 🔒 REVIEWER BLOCK CHECK (FIXED)                                            */
    /* -------------------------------------------------------------------------- */

    // ✅ Fetch reviewer assigned booklets
    const reviewerBooklets = await BookletAnswerPdf.find({
      bookletTaskId: task._id,
    }).sort({ createdAt: 1 });

    if (!reviewerBooklets.length) {
      return res.status(404).json({
        message: "No booklets assigned to this reviewer task.",
      });
    }

    // ✅ Keep current index valid after rollback
    if (task.currentFileIndex > reviewerBooklets.length) {
      task.currentFileIndex = reviewerBooklets.length;
      await task.save();
    }

    if (task.currentFileIndex <= 0) {
      task.currentFileIndex = 1;
      await task.save();
    }

    /* -------------------------------------------------------------------------- */
    /* ⏱️ TASK TIMER LOGIC                                                        */
    /* -------------------------------------------------------------------------- */

    if (!task.startTime) {
      task.startTime = new Date();
      task.lastResumedAt = new Date();
      task.status = "active";

      await task.save();
    }

    const subject = await Subject.findOne({
      code: task.subjectCode,
    });

    if (!subject) {
      return res.status(404).json({
        message: "Subject not found",
      });
    }

    const courseSchemaRel = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });

    if (!courseSchemaRel) {
      return res.status(404).json({
        message: "Schema relation not found",
      });
    }

    const schemaDetails = await Schema.findById(courseSchemaRel.schemaId);

    if (!schemaDetails) {
      return res.status(404).json({
        message: "Schema not found",
      });
    }

    const maxTime = schemaDetails.maxTime;

    let remainingSeconds = 0;

    if (task.status === "paused" && task.remainingTimeInSec != null) {
      remainingSeconds = task.remainingTimeInSec;

      task.lastResumedAt = new Date();
      task.status = "active";

      await task.save();
    } else if (task.status === "active" && task.lastResumedAt) {
      const elapsedSeconds = Math.floor(
        (new Date() - task.lastResumedAt) / 1000,
      );

      remainingSeconds = Math.max(
        (task.remainingTimeInSec ?? maxTime * 60) - elapsedSeconds,
        0,
      );
    } else {
      remainingSeconds = maxTime * 60;
    }

    /* -------------------------------------------------------------------------- */
    /* 📂 FOLDER SETUP                                                            */
    /* -------------------------------------------------------------------------- */

    const rootFolder = path.join(__dirname, "processedFolder");

    const subjectFolder = path.join(rootFolder, task.subjectCode);

    if (!fs.existsSync(subjectFolder)) {
      return res.status(404).json({
        message: "Subject folder not found",
      });
    }

    const extractedBookletsFolder = path.join(
      subjectFolder,
      "extractedBooklets",
    );

    if (!fs.existsSync(extractedBookletsFolder)) {
      fs.mkdirSync(extractedBookletsFolder, {
        recursive: true,
      });
    }

    /* -------------------------------------------------------------------------- */
    /* 📄 FETCH CURRENT BOOKLET                                                   */
    /* -------------------------------------------------------------------------- */

    const assignedPdfs = reviewerBooklets;

    // ✅ Only update pending ones
    await BookletAnswerPdf.updateMany(
      {
        bookletTaskId: task._id,
        status: "false",
      },
      {
        $set: {
          status: "progress",
        },
      },
    );

    const currentPdf = assignedPdfs[task.currentFileIndex - 1];

    console.log("Current pdf for reviewer booklet is this", currentPdf);

    if (!currentPdf) {
      return res.status(404).json({
        message: "No booklet found for current index",
      });
    }

    const pdfPath = path.join(subjectFolder, currentPdf.answerPdfName);

    if (!fs.existsSync(pdfPath)) {
      return res.status(404).json({
        message: `PDF ${currentPdf.answerPdfName} not found`,
      });
    }

    const bookletName = path.basename(currentPdf.answerPdfName, ".pdf");

    const currentPdfFolder = path.join(extractedBookletsFolder, bookletName);

    const extractedBookletPath = `processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}`;

    const questionImagesFolderUrl = `processedFolder/${task.subjectCode}/bookletWiseExtracted/${bookletName}`;

    /* -------------------------------------------------------------------------- */
    /* 🖼️ FETCH BOOKLET IMAGES                                                    */
    /* -------------------------------------------------------------------------- */

    let extractedImages = await BookletAnswerPdfImage.find({
      bookletAnswerPdfId: currentPdf._id,
    }).sort({ page: 1 });

    if (extractedImages.length === 0) {
      if (!fs.existsSync(currentPdfFolder)) {
        fs.mkdirSync(currentPdfFolder, {
          recursive: true,
        });
      }

      const imageFiles = await extractImagesFromPdf(pdfPath, currentPdfFolder);

      const imageDocs = imageFiles.map((img) => {
        const match = img.match(/image_(\d+)\.png$/);

        const page = parseInt(match[1], 10);

        return {
          bookletAnswerPdfId: currentPdf._id,
          name: img,
          page,
          status: "notVisited",
        };
      });

      extractedImages = await BookletAnswerPdfImage.insertMany(imageDocs);
    }

    const bookletImages = extractedImages.map((img) => ({
      page: img.page,
      image: img.name,
      url: `${extractedBookletPath}/${img.name}`,
    }));

    /* -------------------------------------------------------------------------- */
    /* ✅ FINAL RESPONSE                                                           */
    /* -------------------------------------------------------------------------- */

    return res.status(200).json({
      task,

      taskType: "booklet",

      remainingSeconds,

      answerPdfDetails: currentPdf,

      schemaDetails,

      extractedBookletPath,

      questionImagesFolderUrl,

      bookletImages,
    });
  } catch (error) {
    console.error("❌ Error fetching reviewer booklet task:", error);

    return res.status(500).json({
      message: "Failed to process reviewer booklet task",
      error: error.message,
    });
  }
};

// const pauseTask = async (req, res) => {
//   const { id } = req.params;

//   try {
//     if (!isValidObjectId(id)) {
//       return res.status(400).json({ message: "Invalid task ID." });
//     }

//     const task = await Task.findById(id);
//     console.log(task.remainingTimeInSec);
//     if (!task) {
//       return res.status(404).json({ message: "Task not found." });
//     }

//     // Task must be active and started
//     if (task.status !== "active") {
//       return res
//         .status(400)
//         .json({ message: "Only active tasks can be paused." });
//     }

//     if (!task.startTime) {
//       return res
//         .status(400)
//         .json({ message: "Start time not set for this task." });
//     }

//     // Get evaluation time from schema
//     const subject = await Subject.findOne({ code: task.subjectCode });
//     if (!subject) {
//       return res.status(404).json({ message: "Subject not found." });
//     }

//     const schemaRel = await SubjectSchemaRelation.findOne({
//       subjectId: subject._id,
//     });
//     if (!schemaRel) {
//       return res.status(404).json({ message: "Schema relation not found." });
//     }

//     const schema = await Schema.findById(schemaRel.schemaId);
//     if (!schema) {
//       return res.status(404).json({ message: "Schema not found." });
//     }

//     const evaluationTimeInMinutes = schema.evaluationTime;
//     if (
//       !evaluationTimeInMinutes ||
//       typeof evaluationTimeInMinutes !== "number"
//     ) {
//       return res
//         .status(400)
//         .json({ message: "Invalid evaluation time in schema." });
//     }

//     const now = new Date();

//     const lastResumedAt = new Date(task.lastResumedAt);
//     const elapsedSeconds = Math.floor((now - lastResumedAt) / 1000);

//     const prevRemaining =
//       task.remainingTimeInSec != null
//         ? task.remainingTimeInSec
//         : evaluationTimeInMinutes * 60;

//     let remainingSeconds = prevRemaining - elapsedSeconds;
//     if (remainingSeconds < 0) remainingSeconds = 0;

//     // Update the task
//     task.remainingTimeInSec = remainingSeconds;
//     task.status = "paused";

//     await task.save();

//     // Format to HH:mm:ss
//     const formatSecondsToHHMMSS = (totalSeconds) => {
//       const hrs = Math.floor(totalSeconds / 3600);
//       const mins = Math.floor((totalSeconds % 3600) / 60);
//       const secs = totalSeconds % 60;
//       return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(
//         2,
//         "0"
//       )}:${String(secs).padStart(2, "0")}`;
//     };

//     return res.status(200).json({
//       message: "Task paused successfully.",

//       remainingTimeInSec: formatSecondsToHHMMSS(remainingSeconds),
//     });
//   } catch (err) {
//     console.error("Error in pauseTask:", err);
//     return res
//       .status(500)
//       .json({ message: "Failed to pause task", error: err.message });
//   }
// };

// const updateAssignedTask = async (req, res) => {
//   const { id } = req.params;
//   const { status, remainingTimeInSec } = req.body;

//   try {
//     if (!isValidObjectId(id)) {
//       return res.status(400).json({ message: "Invalid task ID." });
//     }

//     const task = await Task.findById(id);
//     if (!task) {
//       return res.status(404).json({ message: "Task not found." });
//     }

//     // Update task fields
//     if (status) task.status = status;
//     if (remainingTimeInSec !== undefined)
//       task.remainingTimeInSec = remainingTimeInSec;

//     await task.save();

//     return res
//       .status(200)
//       .json({ message: "Task updated successfully.", task });
//   } catch (err) {
//     console.error("Error in updateAssignedTask:", err);
//     return res
//       .status(500)
//       .json({ message: "Failed to update task", error: err.message });
//   }
// };

const removeAssignedTask = async (req, res) => {
  const { id } = req.params;

  if (!isValidObjectId(id)) {
    return res.status(400).json({ message: "Invalid task ID." });
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const task = await Task.findById(id).session(session);
    if (!task) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ message: "Task not found" });
    }

    const countOfAnswerPdfs = await AnswerPdf.countDocuments({
      taskId: id,
    }).session(session);

    const subjectcode = task.subjectCode;
    console.log("subjectcode", subjectcode);

    const subject = await Subject.findOne({ code: subjectcode })
      .select("name")
      .session(session);

    if (!subject) {
      throw new Error("Subject not found");
    }

    await SubjectFolderModel.updateOne(
      { folderName: String(subjectcode) },
      {
        $inc: {
          unAllocated: countOfAnswerPdfs, // increment
          allocated: -countOfAnswerPdfs, // decrement
          evaluation_pending: -countOfAnswerPdfs, // decrement
        },
      },
      { session },
    );

    await AnswerPdf.deleteMany({ taskId: id }).session(session);
    await Task.findByIdAndDelete(id).session(session);
    console.log("task is deleted");

    await session.commitTransaction();
    session.endSession();

    return res.status(200).json({
      message: "Task and associated PDFs deleted successfully",
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();

    console.error("Error during task and PDF deletion:", error);
    return res.status(500).json({
      message: "Failed to delete task and associated PDFs",
      error: error.message,
    });
  }
};
// const activeTimers = {}; // To track active timers per task

const waitForExtractedImages = async (
  answerPdfId,
  questiondefinitionId,
  timeoutMs = 8000,
  intervalMs = 500,
) => {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    const images = await AnswerPdfImage.find({
      answerPdfId,
      questiondefinitionId,
    });

    if (images.length > 0) {
      return images;
    }

    await new Promise((r) => setTimeout(r, intervalMs));
  }

  return null; // timeout
};

const getAssignTaskById = async (req, res) => {
  const { id } = req.params;

  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid task ID." });
    }

    const task = await Task.findById(id);

    if (!task) {
      return res.status(404).json({ message: "Task not found." });
    }

    // Initialize task timing
    if (!task.startTime) {
      task.startTime = new Date();
      task.lastResumedAt = new Date();
      task.status = "active";
      await task.save();
    }

    const subject = await Subject.findOne({ code: task.subjectCode });
    if (!subject) {
      return res
        .status(404)
        .json({ message: "Subject not found (create subject)." });
    }

    const courseSchemaRel = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });
    if (!courseSchemaRel) {
      return res.status(404).json({
        message:
          "Schema not found for subject (upload master answer and master question).",
      });
    }

    const schemaDetails = await Schema.findById(courseSchemaRel.schemaId);
    if (!schemaDetails) {
      return res.status(404).json({ message: "Schema not found." });
    }

    const minTime = schemaDetails.minTime;
    const maxTime = schemaDetails.maxTime;

    // Calculate remaining time
    let remainingSeconds = 0;
    if (task.status === "paused" && task.remainingTimeInSec != null) {
      remainingSeconds = task.remainingTimeInSec;
      task.lastResumedAt = new Date();
      task.status = "active";
      await task.save();
    } else if (task.status === "active" && task.lastResumedAt) {
      const elapsedSeconds = Math.floor(
        (new Date() - task.lastResumedAt) / 1000,
      );
      remainingSeconds = Math.max(
        (task.remainingTimeInSec ?? maxTime * 60) - elapsedSeconds,
        0,
      );
    } else {
      remainingSeconds = maxTime * 60;
    }

    // Folder setup
    const rootFolder = path.join(__dirname, "processedFolder");
    const subjectFolder = path.join(rootFolder, task.subjectCode);

    if (!fs.existsSync(subjectFolder)) {
      return res.status(404).json({ message: "Subject folder not found." });
    }

    const extractedBookletsFolder = path.join(
      subjectFolder,
      "extractedBooklets",
    );
    if (!fs.existsSync(extractedBookletsFolder)) {
      fs.mkdirSync(extractedBookletsFolder, { recursive: true });
    }

    // Get assigned PDFs
    const assignedPdfs = await AnswerPdf.find({ taskId: task._id });
    if (assignedPdfs.length === 0) {
      return res
        .status(404)
        .json({ message: "No PDFs assigned to this task." });
    }
    // Update pending PDFs to "progress"
    await AnswerPdf.updateMany(
      {
        taskId: task._id,
        questiondefinitionId: task.questiondefinitionId,
        status: "false",
      },
      { $set: { status: "progress" } },
    );

    console.log(`📊 TOTAL PDFS ASSIGNED: ${assignedPdfs.length}`);

    const currentPdf = assignedPdfs[task.currentFileIndex - 1];
    if (!currentPdf) {
      return res
        .status(404)
        .json({ message: "No PDF found for the current file index." });
    }

    console.log(`📄 CURRENT PDF: ${currentPdf.answerPdfName}`);
    console.log(`📁 Current File Index: ${task.currentFileIndex}`);

    const pdfPath = path.join(subjectFolder, currentPdf.answerPdfName);

    if (!fs.existsSync(pdfPath)) {
      return res.status(404).json({
        message: `PDF file ${currentPdf.answerPdfName} not found.`,
      });
    }

    const bookletName = path.basename(currentPdf.answerPdfName, ".pdf");

    const currentPdfFolder = path.join(extractedBookletsFolder, bookletName);
    // console.log('FILE PATH IN DOUBT ',currentPdfFolder)

    let extractedBookletPath = `processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}`;

    // ✅ Build base URL for HTTP access
    const baseUrl = `${req.protocol}://${req.get("host")}`;

    console.log("assigned pdf data", baseUrl);
    const questionImagesFolderUrl = `processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}/questionImages/${task.questiondefinitionId}`;

    // ✅ Check if images already extracted

    let extractedImages = await waitForExtractedImages(
      currentPdf._id,
      task.questiondefinitionId,
    );

    if (!extractedImages) {
      return res.status(202).json({
        message: "Question images are still processing",
        status: "PROCESSING",
      });
    }

    // let extractedImages = await AnswerPdfImage.find({
    //   answerPdfId: currentPdf._id,
    //   questiondefinitionId: task.questiondefinitionId, // ← ADD THIS
    // }).sort({ page: 1 });

    // console.log(
    //   `🖼️ EXISTING EXTRACTED IMAGES IN DATABASE: ${extractedImages.length}`,
    // );
    const questionDef = await QuestionDefinition.findById(
      task.questiondefinitionId,
    );

    console.log("questionDef", questionDef);

    const questionPages = new Set(questionDef.page);
    console.log("questionPages", questionPages);

    if (extractedImages.length === 0) {
      return res.status(202).json({
        message: "Question images are not ready yet",
        status: "PROCESSING",
      });
    }

    // ✅ If no images, extract them from PDF
    // if (extractedImages.length === 0) {
    //   console.log("📤 Extracting images from PDF for the first time...");

    //   if (!fs.existsSync(currentPdfFolder)) {
    //     fs.mkdirSync(currentPdfFolder, { recursive: true });
    //   }

    // const imageFiles = await extractImagesFromPdf(pdfPath, currentPdfFolder); // still all pages

    //   const imageDocs = imageFiles
    //     .map((imageFileName) => {
    //       const match = imageFileName.match(/image_(\d+)\.png$/);
    //       if (!match) return null;
    //       const pageNumber = parseInt(match[1], 10);

    //       // Only save pages that belong to this question
    //       if (!questionPages.has(pageNumber)) return null;

    //       return {
    //         answerPdfId: currentPdf._id,
    //         questiondefinitionId: questionDef._id,
    //         name: imageFileName,
    //         page: pageNumber,
    //         // ← add this field to schema if not already
    //         status: "notVisited",
    //       };
    //     })
    //     .filter(Boolean);

    //   if (imageDocs.length === 0) {
    //     console.warn(
    //       "No pages match this question definition → possible config error",
    //     );
    //   }

    //   extractedImages = await AnswerPdfImage.insertMany(imageDocs);

    //   // const imageDocs = imageFiles.map((imageFileName, ) => ({
    //   //   answerPdfId: currentPdf._id,
    //   //   questionDef,

    //   //   name: imageFileName,
    //   //   status: i === 0 ? "visited" : "notVisited",
    //   // }));

    //   // extractedImages = await AnswerPdfImage.insertMany(imageDocs);
    //   // console.log(`✅ Extracted ${extractedImages.length} images from PDF`);
    // }

    // ✅ Validate questionDefinitionId
    if (!task.questiondefinitionId) {
      return res.status(400).json({
        message: "Task missing questionDefinitionId",
      });
    }

    console.log("questionDefinitionId:", task.questiondefinitionId.toString());

    // ✅ Get question definition

    if (!questionDef || !questionDef.coordinates) {
      return res.status(404).json({
        message: "QuestionDefinition or coordinates not found",
      });
    }

    console.log(
      "Question coordinates:",
      JSON.stringify(questionDef.coordinates, null, 2),
    );

    // ✅ Extract question images
    const questionImagesFolder = path.join(
      currentPdfFolder,
      "questionImages",
      String(task.questiondefinitionId),
    );

    console.log("📁 Question images output folder:", questionImagesFolder);

    // When calling extractQuestionImages
    const relevantImages = extractedImages.filter((img) =>
      questionPages.has(img.page),
    );

    console.log("relevantImages:", relevantImages);

    const questionImages = await extractQuestionImages(
      questionDef.coordinates,
      relevantImages, // ← only pages of this question
      currentPdfFolder,
      questionImagesFolder,
    );

    console.log(`✅ Question images extracted: ${questionImages.length}`);

    // ✅ ADD URLs TO EACH QUESTION IMAGE
    const questionImagesWithUrls = questionImages.map((img) => ({
      ...img,
      url: `${questionImagesFolderUrl}/${img.image}`,
    }));

    console.log("questionimahgesurl", questionImagesWithUrls);

    // ✅ Return response with question images
    return res.status(200).json({
      task,
      questionDef,
      remainingSeconds,
      answerPdfDetails: currentPdf,
      schemaDetails,
      extractedBookletPath,
      questionImagesPath: `${extractedBookletPath}/questionImages/${task.questiondefinitionId}`,
      questionImagesFolderUrl, // ✅ Folder URL
      questionImages: questionImagesWithUrls, // ✅ Images with individual URLs
    });
  } catch (error) {
    console.error("❌ Error fetching task:", error.message);
    console.error(error.stack);
    res.status(500).json({
      message: "Failed to process task",
      error: error.message,
    });
  }
};
// const getAssignTaskById = async (req, res) => {
//   const { id } = req.params;

//   try {
//     if (!isValidObjectId(id)) {
//       return res.status(400).json({ message: "Invalid task ID." });
//     }

//     const task = await Task.findById(id);

//     if (!task) {
//       return res.status(404).json({ message: "Task not found." });
//     }

//     // Initialize task timing
//     if (!task.startTime) {
//       task.startTime = new Date();
//       task.lastResumedAt = new Date();
//       task.status = "active";
//       await task.save();
//     }

//     const subject = await Subject.findOne({ code: task.subjectCode });
//     if (!subject) {
//       return res
//         .status(404)
//         .json({ message: "Subject not found (create subject)." });
//     }

//     const courseSchemaRel = await SubjectSchemaRelation.findOne({
//       subjectId: subject._id,
//     });
//     if (!courseSchemaRel) {
//       return res.status(404).json({
//         message:
//           "Schema not found for subject (upload master answer and master question).",
//       });
//     }

//     const schemaDetails = await Schema.findById(courseSchemaRel.schemaId);
//     if (!schemaDetails) {
//       return res.status(404).json({ message: "Schema not found." });
//     }

//     const minTime = schemaDetails.minTime;
//     const maxTime = schemaDetails.maxTime;

//     // Calculate remaining time
//     let remainingSeconds = 0;
//     if (task.status === "paused" && task.remainingTimeInSec != null) {
//       remainingSeconds = task.remainingTimeInSec;
//       task.lastResumedAt = new Date();
//       task.status = "active";
//       await task.save();
//     } else if (task.status === "active" && task.lastResumedAt) {
//       const elapsedSeconds = Math.floor(
//         (new Date() - task.lastResumedAt) / 1000,
//       );
//       remainingSeconds = Math.max(
//         (task.remainingTimeInSec ?? maxTime * 60) - elapsedSeconds,
//         0,
//       );
//     } else {
//       remainingSeconds = maxTime * 60;
//     }

//     // Folder setup
//     const rootFolder = path.join(__dirname, "processedFolder");
//     const subjectFolder = path.join(rootFolder, task.subjectCode);

//     if (!fs.existsSync(subjectFolder)) {
//       return res.status(404).json({ message: "Subject folder not found." });
//     }

//     const extractedBookletsFolder = path.join(
//       subjectFolder,
//       "extractedBooklets",
//     );
//     if (!fs.existsSync(extractedBookletsFolder)) {
//       fs.mkdirSync(extractedBookletsFolder, { recursive: true });
//     }

//     // Get assigned PDFs
//     const assignedPdfs = await AnswerPdf.find({ taskId: task._id });

//     // Update pending PDFs to "progress"
//     await AnswerPdf.updateMany(
//       {
//         taskId: task._id,
//         questiondefinitionId: task.questiondefinitionId,
//         status: "false",
//       },
//       { $set: { status: "progress" } },
//     );

//     if (assignedPdfs.length === 0) {
//       return res
//         .status(404)
//         .json({ message: "No PDFs assigned to this task." });
//     }

//     console.log(`📊 TOTAL PDFS ASSIGNED: ${assignedPdfs.length}`);

//     const currentPdf = assignedPdfs[task.currentFileIndex - 1];
//     if (!currentPdf) {
//       return res
//         .status(404)
//         .json({ message: "No PDF found for the current file index." });
//     }

//     console.log(`📄 CURRENT PDF: ${currentPdf.answerPdfName}`);
//     console.log(`📁 Current File Index: ${task.currentFileIndex}`);

//     const pdfPath = path.join(subjectFolder, currentPdf.answerPdfName);
//     if (!fs.existsSync(pdfPath)) {
//       return res.status(404).json({
//         message: `PDF file ${currentPdf.answerPdfName} not found.`,
//       });
//     }

//     const bookletName = path.basename(currentPdf.answerPdfName, ".pdf");

//     const currentPdfFolder = path.join(extractedBookletsFolder, bookletName);

//     let extractedBookletPath = `processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}`;

//     // ✅ Build base URL for HTTP access
//     const baseUrl = `${req.protocol}://${req.get("host")}`;

//     const questionImagesFolderUrl = `processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}/questionImages/${task.questiondefinitionId}`;

//     // ✅ Check if images already extracted
//     let extractedImages = await AnswerPdfImage.find({
//       answerPdfId: currentPdf._id,
//       questiondefinitionId: task.questiondefinitionId, // ← ADD THIS
//     }).sort({ page: 1 });

//     console.log(
//       `🖼️ EXISTING EXTRACTED IMAGES IN DATABASE: ${extractedImages.length}`,
//     );
//     const questionDef = await QuestionDefinition.findById(
//       task.questiondefinitionId,
//     );

//     const questionPages = new Set(questionDef.page);
//     console.log("questionPages", questionPages);

//     // ✅ If no images, extract them from PDF
//     if (extractedImages.length === 0) {
//       console.log("📤 Extracting images from PDF for the first time...");

//       if (!fs.existsSync(currentPdfFolder)) {
//         fs.mkdirSync(currentPdfFolder, { recursive: true });
//       }

//       const imageFiles = await extractImagesFromPdf(pdfPath, currentPdfFolder); // still all pages

//       const imageDocs = imageFiles
//         .map((imageFileName) => {
//           const match = imageFileName.match(/image_(\d+)\.png$/);
//           if (!match) return null;
//           const pageNumber = parseInt(match[1], 10);

//           // Only save pages that belong to this question
//           if (!questionPages.has(pageNumber)) return null;

//           return {
//             answerPdfId: currentPdf._id,
//             questiondefinitionId: questionDef._id,
//             name: imageFileName,
//             page: pageNumber,
//             // ← add this field to schema if not already
//             status: "notVisited",
//           };
//         })
//         .filter(Boolean);

//       if (imageDocs.length === 0) {
//         console.warn(
//           "No pages match this question definition → possible config error",
//         );
//       }

//       extractedImages = await AnswerPdfImage.insertMany(imageDocs);

//       // const imageDocs = imageFiles.map((imageFileName, ) => ({
//       //   answerPdfId: currentPdf._id,
//       //   questionDef,

//       //   name: imageFileName,
//       //   status: i === 0 ? "visited" : "notVisited",
//       // }));

//       // extractedImages = await AnswerPdfImage.insertMany(imageDocs);
//       // console.log(`✅ Extracted ${extractedImages.length} images from PDF`);
//     }

//     // ✅ Validate questionDefinitionId
//     if (!task.questiondefinitionId) {
//       return res.status(400).json({
//         message: "Task missing questionDefinitionId",
//       });
//     }

//     console.log("questionDefinitionId:", task.questiondefinitionId.toString());

//     // ✅ Get question definition

//     if (!questionDef || !questionDef.coordinates) {
//       return res.status(404).json({
//         message: "QuestionDefinition or coordinates not found",
//       });
//     }

//     console.log(
//       "Question coordinates:",
//       JSON.stringify(questionDef.coordinates, null, 2),
//     );

//     // ✅ Extract question images
//     const questionImagesFolder = path.join(
//       currentPdfFolder,
//       "questionImages",
//       String(task.questiondefinitionId),
//     );

//     console.log("📁 Question images output folder:", questionImagesFolder);

//     // When calling extractQuestionImages
//     const relevantImages = extractedImages.filter((img) =>
//       questionPages.has(img.page),
//     );

//     console.log("relevantImages:", relevantImages);

//     const questionImages = await extractQuestionImages(
//       questionDef.coordinates,
//       relevantImages, // ← only pages of this question
//       currentPdfFolder,
//       questionImagesFolder,
//     );

//     console.log(`✅ Question images extracted: ${questionImages.length}`);

//     // ✅ ADD URLs TO EACH QUESTION IMAGE
//     const questionImagesWithUrls = questionImages.map((img) => ({
//       ...img,
//       url: `${questionImagesFolderUrl}/${img.image}`,
//     }));

//     console.log("questionimahgesurl", questionImagesWithUrls);

//     // ✅ Return response with question images
//     return res.status(200).json({
//       task,
//       questionDef,
//       remainingSeconds,
//       answerPdfDetails: currentPdf,
//       schemaDetails,
//       extractedBookletPath,
//       questionImagesPath: `${extractedBookletPath}/questionImages/${task.questiondefinitionId}`,
//       questionImagesFolderUrl, // ✅ Folder URL
//       questionImages: questionImagesWithUrls, // ✅ Images with individual URLs
//     });
//   } catch (error) {
//     console.error("❌ Error fetching task:", error.message);
//     console.error(error.stack);
//     res.status(500).json({
//       message: "Failed to process task",
//       error: error.message,
//     });
//   }
// };
// Utility to clear interval for a task

// const getAssignTaskById = async (req, res) => {
//   const { id } = req.params;

//   // ✅ SSE HEADERS (MANDATORY)
//   res.setHeader("Content-Type", "text/event-stream");
//   res.setHeader("Cache-Control", "no-cache");
//   res.setHeader("Connection", "keep-alive");
//   res.flushHeaders();

//   try {
//     if (!isValidObjectId(id)) {
//       res.write(
//         `event: error\ndata: ${JSON.stringify({ message: "Invalid task ID" })}\n\n`,
//       );
//       return res.end();
//     }

//     const task = await Task.findById(id);
//     if (!task) {
//       res.write(
//         `event: error\ndata: ${JSON.stringify({ message: "Task not found" })}\n\n`,
//       );
//       return res.end();
//     }

//     // Initialize task timing
//     if (!task.startTime) {
//       task.startTime = new Date();
//       task.lastResumedAt = new Date();
//       task.status = "active";
//       await task.save();
//     }

//     const subject = await Subject.findOne({ code: task.subjectCode });
//     if (!subject) {
//       res.write(
//         `event: error\ndata: ${JSON.stringify({ message: "Subject not found" })}\n\n`,
//       );
//       return res.end();
//     }

//     const courseSchemaRel = await SubjectSchemaRelation.findOne({
//       subjectId: subject._id,
//     });
//     if (!courseSchemaRel) {
//       res.write(
//         `event: error\ndata: ${JSON.stringify({ message: "Schema not found" })}\n\n`,
//       );
//       return res.end();
//     }

//     const schemaDetails = await Schema.findById(courseSchemaRel.schemaId);
//     if (!schemaDetails) {
//       res.write(
//         `event: error\ndata: ${JSON.stringify({ message: "Schema details missing" })}\n\n`,
//       );
//       return res.end();
//     }

//     // Remaining time calculation
//     let remainingSeconds = schemaDetails.maxTime * 60;
//     if (task.status === "paused" && task.remainingTimeInSec != null) {
//       remainingSeconds = task.remainingTimeInSec;
//     }

//     // ✅ SEND INITIAL METADATA FIRST
//     res.write(
//       `event: init\ndata: ${JSON.stringify({
//         taskId: task._id,
//         subjectCode: task.subjectCode,
//         questiondefinitionId: task.questiondefinitionId,
//         remainingSeconds,
//         message: "Task initialized, streaming images",
//       })}\n\n`,
//     );

//     // Folder setup
//     const rootFolder = path.join(__dirname, "processedFolder");
//     const subjectFolder = path.join(rootFolder, task.subjectCode);

//     const assignedPdfs = await AnswerPdf.find({ taskId: task._id });
//     if (!assignedPdfs.length) {
//       res.write(
//         `event: error\ndata: ${JSON.stringify({ message: "No PDFs assigned" })}\n\n`,
//       );
//       return res.end();
//     }

//     const currentPdf = assignedPdfs[task.currentFileIndex - 1];
//     const pdfPath = path.join(subjectFolder, currentPdf.answerPdfName);

//     const bookletName = path.basename(currentPdf.answerPdfName, ".pdf");
//     const extractedBookletsFolder = path.join(
//       subjectFolder,
//       "extractedBooklets",
//     );
//     const currentPdfFolder = path.join(extractedBookletsFolder, bookletName);

//     if (!fs.existsSync(currentPdfFolder)) {
//       fs.mkdirSync(currentPdfFolder, { recursive: true });
//     }

//     const questionDef = await QuestionDefinition.findById(
//       task.questiondefinitionId,
//     );
//     const questionPages = new Set(questionDef.page);

//     let extractedImages = await AnswerPdfImage.find({
//       answerPdfId: currentPdf._id,
//       questiondefinitionId: task.questiondefinitionId,
//     }).sort({ page: 1 });

//     if (!extractedImages.length) {
//       const imageFiles = await extractImagesFromPdf(pdfPath, currentPdfFolder);

//       const imageDocs = imageFiles
//         .map((name) => {
//           const m = name.match(/image_(\d+)\.png$/);
//           if (!m) return null;
//           const page = parseInt(m[1], 10);
//           if (!questionPages.has(page)) return null;
//           return {
//             answerPdfId: currentPdf._id,
//             questiondefinitionId: questionDef._id,
//             name,
//             page,
//             status: "notVisited",
//           };
//         })
//         .filter(Boolean);

//       extractedImages = await AnswerPdfImage.insertMany(imageDocs);
//     }

//     const questionImagesFolder = path.join(
//       currentPdfFolder,
//       "questionImages",
//       String(task.questiondefinitionId),
//     );
//     const baseUrl = `${req.protocol}://${req.get("host")}`;

//     const questionImagesFolderUrl = `${baseUrl}/processedFolder/${task.subjectCode}/extractedBooklets/${bookletName}/questionImages/${task.questiondefinitionId}`;

//     // 🔥 STREAM IMAGES ONE BY ONE
//     for (const img of extractedImages) {
//       const croppedImages = await extractQuestionImages(
//         questionDef.coordinates,
//         [img],
//         currentPdfFolder,
//         questionImagesFolder,
//       );

//       if (!croppedImages.length) continue;

//       res.write(
//         `event: image\ndata: ${JSON.stringify({
//           page: img.page,
//           image: croppedImages[0].image,
//           url: `${questionImagesFolderUrl}/${croppedImages[0].image}`,
//         })}\n\n`,
//       );
//     }

//     // ✅ FINISH STREAM
//     res.write(
//       `event: done\ndata: ${JSON.stringify({ message: "All images streamed" })}\n\n`,
//     );
//     res.end();
//   } catch (error) {
//     console.error(error);
//     res.write(
//       `event: error\ndata: ${JSON.stringify({ message: error.message })}\n\n`,
//     );
//     res.end();
//   }
// };

const getAllTaskHandler = async (req, res) => {
  try {
    /* ---------------------------------------------------- */
    /* QUESTION-WISE TASKS                                  */
    /* ---------------------------------------------------- */

    const questionTasks = await Task.find().populate(
      "userId",
      "name email"
    );

    /* ---------------------------------------------------- */
    /* BOOKLET-WISE TASKS                                   */
    /* ---------------------------------------------------- */

    const bookletTasks = await BookletTask.find().populate(
      "userId",
      "name email"
    );

    /* ---------------------------------------------------- */
    /* QA BOOKLET TASKS                                     */
    /* ---------------------------------------------------- */

    const qaBookletTasks = await QABookletTask.find().populate(
      "userId",
      "name email"
    );

    /* ---------------------------------------------------- */
    /* SCANNER TASKS                                        */
    /* ---------------------------------------------------- */

    const scannerTasks = await ScannerTask.find().populate(
      "userId",
      "subjectCode"
    );

    /* ---------------------------------------------------- */
    /* ADD TASK TYPE FOR FRONTEND IDENTIFICATION            */
    /* ---------------------------------------------------- */

    const formattedQuestionTasks = questionTasks.map((task) => ({
      ...task.toObject(),
      taskCategory: "question",
    }));

    const formattedBookletTasks = bookletTasks.map((task) => ({
      ...task.toObject(),
      taskCategory: "booklet",
    }));

    const formattedQATasks = qaBookletTasks.map((task) => ({
      ...task.toObject(),
      taskCategory: "qa",
    }));

    /* ---------------------------------------------------- */
    /* MERGE ALL TASKS                                      */
    /* ---------------------------------------------------- */

    const tasks = [
      ...formattedQuestionTasks,
      ...formattedBookletTasks,
      ...formattedQATasks,
    ];

    res.status(200).json({
      tasks,
      scannerTasks,
    });
  } catch (error) {
    console.error("Error fetching tasks:", error);

    res.status(500).json({
      message: "Failed to fetch tasks",
      error: error.message,
    });
  }
};

const getAllScannerTasks = async (req, res) => {
  try {
    const scannerTasks = await ScannerTask.find({
      status: { $ne: "success" },
    }).populate("userId");

    res.status(200).json({
      success: true,
      count: scannerTasks.length,
      data: scannerTasks,
    });
  } catch (error) {
    console.error("Error fetching scanner tasks:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch scanner tasks",
      error: error.message,
    });
  }
};

const getAllAssignedTaskByUserId = async (req, res) => {
  const { userId } = req.params;

  try {
    if (!isValidObjectId(userId)) {
      return res.status(400).json({ message: "Invalid user ID." });
    }

    // 🔹 1️⃣ Question-wise Tasks
    const questionTasks = await Task.find({
      userId,
      status: { $ne: "success" },
    }).lean();

    // 🔹 2️⃣ Booklet-wise Tasks
    const bookletTasks = await BookletTask.find({
      userId,
      status: { $ne: "success" },
    }).lean();

    // 🔹 3️⃣ Add taskType for frontend clarity
    const formattedQuestionTasks = questionTasks.map((task) => ({
      ...task,
      taskType: "question",
    }));

    const formattedBookletTasks = bookletTasks.map((task) => ({
      ...task,
      taskType: "booklet",
    }));

    const allTasks = [...formattedQuestionTasks, ...formattedBookletTasks];

    if (allTasks.length === 0) {
      return res.status(200).json([]);
    }

    return res.status(200).json(allTasks);
  } catch (error) {
    console.error("Error fetching tasks:", error);
    return res.status(500).json({
      message: "Failed to fetch tasks",
      error: error.message,
    });
  }
};

const updateCurrentIndex = async (req, res) => {
  const { id } = req.params;
  const { currentIndex } = req.body;

  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid task ID." });
    }

    if (!currentIndex) {
      return res.status(400).json({ message: "Invalid current index." });
    }

    const task = await BookletTask.findById(id);
    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    // Ensure currentIndex is a valid number and within the range of totalFiles
    if (currentIndex < 1 || currentIndex > task.totalFiles) {
      return res.status(400).json({
        message: `currentIndex should be between 1 and ${task.totalFiles}`,
      });
    }

    // Update currentFileIndex
    task.currentFileIndex = currentIndex;
    await task.save();

    res.status(200).json(task);
  } catch (error) {
    console.error("Error updating task:", error);
    res
      .status(500)
      .json({ message: "Failed to update task", error: error.message });
  }
};

const getQuestionDefinitionTaskId = async (req, res) => {
  const { answerPdfId, taskId } = req.query;

  try {
    // Validate IDs
    if (!isValidObjectId(taskId)) {
      return res.status(400).json({ message: "Invalid task ID." });
    }

    if (!isValidObjectId(answerPdfId)) {
      return res.status(400).json({ message: "Invalid answerPdfId." });
    }

    // Retrieve the task
    const task = await Task.findById(taskId);

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    const subject = await Subject.findOne({ code: task.subjectCode });

    if (!subject) {
      return res
        .status(404)
        .json({ message: "Subject not found (create subject)." });
    }

    const courseSchemaDetails = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });

    if (!courseSchemaDetails) {
      return res.status(404).json({
        message:
          "Schema not found for the subject (upload master answer and master question).",
      });
    }

    const schemaDetails = await Schema.findOne({
      _id: courseSchemaDetails.schemaId,
    });

    if (!schemaDetails) {
      return res.status(404).json({ message: "Schema not found." });
    }

    // Fetch all QuestionDefinitions for the schema
    const questionDefinitions = await QuestionDefinition.find({
      schemaId: schemaDetails.id,
    });

    if (!questionDefinitions || questionDefinitions.length === 0) {
      return res.status(404).json({ message: "No QuestionDefinitions found" });
    }

    // Fetch Marks data based on the provided answerPdfId and questionDefinitionId
    const marksData = await Marks.find({ answerPdfId: answerPdfId });

    // Add marks related data to the question definitions
    const enrichedQuestionDefinitions = await Promise.all(
      questionDefinitions.map(async (question) => {
        // Find the related Marks entry for the current questionDefinitionId
        const marks = marksData.find(
          (m) => m.questionDefinitionId.toString() === question._id.toString(),
        );

        // If Marks entry exists, add its data, otherwise leave as empty
        const marksInfo = marks
          ? {
              allottedMarks: marks.allottedMarks,
              answerPdfId: marks.answerPdfId,
              timerStamps: marks.timerStamps,
              isMarked: marks.isMarked,
            }
          : {
              allottedMarks: 0,
              answerPdfId: answerPdfId,
              timerStamps: "",
              isMarked: false,
            };

        // Return the enriched question with Marks data
        return {
          ...question.toObject(),
          ...marksInfo,
        };
      }),
    );

    // Send the enriched data as a response
    res.status(200).json(enrichedQuestionDefinitions);
  } catch (error) {
    console.error("Error fetching tasks:", error);
    res
      .status(500)
      .json({ message: "Failed to fetch tasks", error: error.message });
  }
};

const getAllTasksBasedOnSubjectCode = async (req, res) => {
  const { subjectcode } = req.query;

  console.log("subject code is this -:", subjectcode);

  try {
    if (!subjectcode) {
      return res.status(400).json({ message: "Subject code is required." });
    }

    const subject = await Subject.findOne({ code: subjectcode });
    const schemaRelation = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });
    // console.log("subject", schemaRelation);
    const schema = await Schema.findById(schemaRelation.schemaId);
    // console.log("schema Id is this -:", schema);

    res.status(200).json({
      numberOfPage: schema.numberOfPage,
      templateId: schema.templateId,
    });
  } catch (error) {
    console.error("Error fetching tasks:", error);
    res
      .status(500)
      .json({ message: "Failed to fetch tasks", error: error.message });
  }
};

const getUsersFormanualAssign = async (req, res) => {
  const { subjectCode } = req.params;

  try {
    const subject = await Subject.findOne({ code: subjectCode });

    if (!subject) {
      return res.status(404).json({
        message: "Invalid subject code",
      });
    }

    const subjectId = subject._id;

    const users = await User.find({
      subjectCode: subjectId,
    });

    const usersFormanualAssign = [];

    // Today's range
    // const startOfDay = new Date();
    // startOfDay.setHours(0, 0, 0, 0);

    // const endOfDay = new Date();
    // endOfDay.setHours(23, 59, 59, 999);

    const endOfDay = new Date();
    const startOfDay = new Date(Date.now() - 30 * 1000); // last 30 seconds

    for (const user of users) {
      const maximumBooklets = user.maxBooklets || 0;

      let matchCondition = {
        userId: user._id,
        status: { $in: ["active", "inactive"] },
      };

      // For perDay users count only today's assignments
      if (user.limitType === "perDay") {
        matchCondition.createdAt = {
          $gte: startOfDay,
          $lte: endOfDay,
        };
      }

      const result = await BookletTask.aggregate([
        {
          $match: matchCondition,
        },
        {
          $group: {
            _id: null,
            total: {
              $sum: "$totalBooklets",
            },
          },
        },
      ]);

      const assignedBooklets =
        result.length > 0 ? result[0].total : 0;

      usersFormanualAssign.push({
        userId: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        limitType: user.limitType || "total",
        maxBooklets: maximumBooklets,
        assignedBooklets,
        remaining: Math.max(
          0,
          maximumBooklets - assignedBooklets
        ),
      });
    }

    return res.status(200).json(usersFormanualAssign);
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      message: "Something went wrong",
      error: err.message,
    });
  }
};

const getEvaluatorBookletMarks = async (req, res) => {
  try {
    const { bookletAnswerPdfId } = req.params;

    if (!bookletAnswerPdfId) {
      return res.status(400).json({
        success: false,
        message: "bookletAnswerPdfId is required",
      });
    }

    console.log("==============================================");
    console.log("🔍 GET EVALUATOR MARKS");
    console.log("PDF ID:", bookletAnswerPdfId);
    console.log("==============================================");

    /* ===================================================== */
    /* 🔹 1. FIRST CHECK BOOKLET-WISE FLOW                   */
    /* ===================================================== */

    const booklet = await BookletAnswerPdf.findById(
      bookletAnswerPdfId
    );

    if (booklet) {
      console.log("📘 Booklet-wise PDF found");

      /* --------------------------------------------------- */
      /* 🔹 GET BOOKLET TASK                                  */
      /* --------------------------------------------------- */

      const bookletTaskId = booklet.bookletTaskId;

      if (!bookletTaskId) {
        return res.status(404).json({
          success: false,
          message: "Booklet task not found in booklet",
        });
      }

      /* --------------------------------------------------- */
      /* 🔹 GET BOOKLET TASK                                  */
      /* --------------------------------------------------- */

      const task = await BookletTask.findById(
        bookletTaskId
      );

      if (!task) {
        return res.status(404).json({
          success: false,
          message: "Booklet task not found",
        });
      }

      /* --------------------------------------------------- */
      /* 🔹 GET EVALUATOR ID                                  */
      /* --------------------------------------------------- */

      const evaluatorId = task.evaluatorId;

      if (!evaluatorId) {
        return res.status(404).json({
          success: false,
          message: "Evaluator not assigned",
        });
      }

      console.log(
        "👤 Booklet-wise evaluator:",
        evaluatorId.toString()
      );

      /* --------------------------------------------------- */
      /* 🔹 BOOKLET-WISE MARKS PATH                          */
      /* --------------------------------------------------- */

      const marksPath = path.join(
        process.cwd(),
        "BookletAnnotations",
        String(evaluatorId),
        String(bookletAnswerPdfId),
        "marks.json"
      );

      console.log(
        "📁 Booklet-wise marks path:",
        marksPath
      );

      /* --------------------------------------------------- */
      /* 🔹 CHECK MARKS FILE                                 */
      /* --------------------------------------------------- */

      if (!fs.existsSync(marksPath)) {
        return res.status(404).json({
          success: false,
          message: "Evaluator marks not found",
        });
      }

      /* --------------------------------------------------- */
      /* 🔹 READ MARKS                                       */
      /* --------------------------------------------------- */

      const marksData = JSON.parse(
        fs.readFileSync(marksPath, "utf8")
      );

      const marks = marksData?.marks || [];

      console.log(
        "✅ Booklet-wise marks found:",
        marks.length
      );

      return res.status(200).json({
        success: true,
        flow: "booklet",
        bookletAnswerPdfId,
        evaluatorId,
        totalMarks: marks.length,
        marks,
      });
    }

    /* ===================================================== */
    /* 🔹 2. QUESTION-WISE FLOW                              */
    /* ===================================================== */

    console.log(
      "📄 Booklet-wise PDF not found"
    );

    console.log(
      "🔄 Checking question-wise AnswerPdf..."
    );

    const answerPdf = await AnswerPdf.findById(
      bookletAnswerPdfId
    );

    if (!answerPdf) {
      return res.status(404).json({
        success: false,
        message:
          "Neither booklet-wise nor question-wise PDF found",
      });
    }

    console.log(
      "📄 Question-wise AnswerPdf found:",
      answerPdf._id.toString()
    );

    /* --------------------------------------------------- */
    /* 🔹 GET QUESTION-WISE TASK                            */
    /* --------------------------------------------------- */

    const taskId = answerPdf.taskId;

    if (!taskId) {
      return res.status(404).json({
        success: false,
        message: "Question-wise task not found in AnswerPdf",
      });
    }

    const task = await Task.findById(taskId);

    if (!task) {
      return res.status(404).json({
        success: false,
        message: "Question-wise task not found",
      });
    }

    console.log(
      "📝 Question-wise task:",
      task._id.toString()
    );

    /* --------------------------------------------------- */
    /* 🔹 GET ORIGINAL EVALUATOR ID                        */
    /* --------------------------------------------------- */

    const evaluatorId = task.evaluatorId;

    if (!evaluatorId) {
      return res.status(404).json({
        success: false,
        message:
          "Evaluator not assigned to question-wise reviewer task",
      });
    }

    console.log(
      "👤 Question-wise evaluator:",
      evaluatorId.toString()
    );

    /* ===================================================== */
    /* 🔹 QUESTION-WISE MARKS                                */
    /* ===================================================== */

    /*
     * Question-wise flow uses:
     *
     * Annotations/
     *   evaluatorId/
     *     answerPdfId/
     *       marks.json
     *
     * Booklet-wise flow uses:
     *
     * BookletAnnotations/
     *   evaluatorId/
     *     bookletAnswerPdfId/
     *       marks.json
     */

    const marksPath = path.join(
      process.cwd(),
      "Annotations",
      String(evaluatorId),
      String(answerPdf._id),
      "marks.json"
    );

    console.log(
      "📁 Question-wise evaluator marks path:",
      marksPath
    );

    /* --------------------------------------------------- */
    /* 🔹 CHECK MARKS FILE                                  */
    /* --------------------------------------------------- */

    if (!fs.existsSync(marksPath)) {
      console.log(
        "❌ Question-wise evaluator marks file not found"
      );

      return res.status(404).json({
        success: false,
        message: "Evaluator marks not found",
        flow: "question",
        evaluatorId: evaluatorId.toString(),
        answerPdfId: answerPdf._id.toString(),
        marksPath,
      });
    }

    /* --------------------------------------------------- */
    /* 🔹 READ MARKS                                        */
    /* --------------------------------------------------- */

    const marksData = JSON.parse(
      fs.readFileSync(marksPath, "utf8")
    );

    const marks = marksData?.marks || [];

    console.log(
      "✅ Question-wise evaluator marks found:",
      marks.length
    );

    return res.status(200).json({
      success: true,
      flow: "question",
      bookletAnswerPdfId: answerPdf._id,
      evaluatorId,
      totalMarks: marks.length,
      marks,
    });

  } catch (error) {
    console.error(
      "=============================================="
    );

    console.error(
      "❌ Error fetching evaluator marks"
    );

    console.error(
      "=============================================="
    );

    console.error(error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const copyFolderRecursive = (source, target) => {
  if (!fs.existsSync(source)) return;

  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
  }

  const files = fs.readdirSync(source);

  for (const file of files) {
    const srcPath = path.join(source, file);
    const destPath = path.join(target, file);

    if (fs.lstatSync(srcPath).isDirectory()) {
      copyFolderRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
};

const reassignBookletsCore = async ({
  fromTaskId,
  toUserId,
  transferCount,
  reassignedBy = null,
  taskType = "question",
  evaluatorId,
  forceNewTask = false,
  session,
}) => {
  const isBooklet = taskType === "booklet";

  const TaskModel = isBooklet ? BookletTask : Task;
  const PdfModel = isBooklet ? BookletAnswerPdf : AnswerPdf;

  const fromTask = await TaskModel.findById(fromTaskId).session(session);
  if (!fromTask) throw new Error("Source task not found");

  const toUser = await User.findById(toUserId).session(session);
  if (!toUser) throw new Error("Target user not found");

  const isReviewer = toUser.role === "reviewer";

  let toTask = null;

  if (!forceNewTask) {
    toTask = await TaskModel.findOne({
      userId: toUser._id,
      subjectCode: fromTask.subjectCode,
      questiondefinitionId: fromTask.questiondefinitionId,
      status: { $ne: "success" }, // safer
    }).session(session);
  }

  if (!toTask) {
    toTask = new TaskModel({
      subjectCode: fromTask.subjectCode,
      userId: toUser._id,
      evaluatorId: evaluatorId,
      questiondefinitionId: fromTask.questiondefinitionId,
      totalBooklets: 0,
      status: "inactive",
      currentFileIndex: 1,
      evaluatorId: evaluatorId,
    });

    await toTask.save({ session });
  } else {
    // ✅ if existing task
    if (evaluatorId) {
      toTask.evaluatorId = evaluatorId;
      await toTask.save({ session });
    }
  }

  const pdfs = await PdfModel.find({
    taskId: fromTask._id,
  }).session(session);

  for (const pdf of pdfs) {
    pdf.taskId = toTask._id;
    pdf.status = isReviewer ? "progress" : pdf.status;
    await pdf.save({ session });

    /* ---------------------------------------------------------- */
    /* 🔥 COPY FULL ANNOTATION FOLDER TO REVIEWER */
    /* ---------------------------------------------------------- */
    if (isReviewer && evaluatorId) {
      join(
        "Annotations",
        String(evaluatorId),
        String(pdf._id),
      );

      const targetFolder = path.join(
        "Annotations",
        String(toUserId),
        String(pdf._id),
      );

      console.log(`📁 Checking for source annotation folder: ${sourceFolder}`);
      console.log(`📁 Checking for target annotation folder: ${targetFolder}`);

      if (fs.existsSync(sourceFolder)) {
        // साफ copy (delete old if exists)
        if (fs.existsSync(targetFolder)) {
          fs.rmSync(targetFolder, { recursive: true, force: true });
        }

        copyFolderRecursive(sourceFolder, targetFolder);

        console.log(`📂 Copied full annotation for reviewer → ${pdf._id}`);
      } else {
        console.log(`⚠ No evaluator data found for ${pdf._id}`);
      }
    }
  }

  toTask.totalBooklets += pdfs.length;
  fromTask.totalBooklets = 0;

  await toTask.save({ session });
  await fromTask.save({ session });

  return { transferred: pdfs.length };
};

// const completedBookletHandler = async (req, res) => {
//   const { answerpdfid } = req.params;

//   try {
//     // Validate answerPdfId
//     if (!isValidObjectId(answerpdfid)) {
//       return res.status(400).json({ message: "Invalid task ID." });
//     }

//     const currentPdf = await AnswerPdf.findOne({ _id: answerpdfid });
//     if (!currentPdf) {
//       return res
//         .status(404)
//         .json({ message: "No PDF found for the current file index." });
//     }

//     const task = await Task.findById(currentPdf.taskId);
//     if (!task) {
//       return res.status(404).json({ message: "Task not found." });
//     }

// Find all tasks related to the same subjectCode
// const tasks = await Task.find({ subjectCode: task.subjectCode });

//     // Check if all images are annotated
//     const answerPdfImages = await AnswerPdfImage.find({
//       answerPdfId: currentPdf._id,
//     });
//     const iconsCheck = await Promise.all(
//       answerPdfImages.map(async (answerPdfImage) => {
//         const iconExists = await Icon.findOne({
//           answerPdfImageId: answerPdfImage._id,
//         });
//         return iconExists;
//       })
//     );

//     // if (iconsCheck.includes(null)) {
//     //   return res.status(404).json({
//     //     message: "Ensure all answer sheets are annotated/marked.",
//     //     success: false,
//     //   });
//     // }

//     // Update AnswerPdf status to 'true'
//     await AnswerPdf.findByIdAndUpdate(currentPdf._id, { status: "true" });

//     let totalBooklets = 0;
//     let completedBooklets = 0;

//     // Process each task and update the booklet counts
//     for (const currentTask of tasks) {
//       const answerPdfs = await AnswerPdf.find({
//         taskId: currentTask._id,
//         status: "true",
//       });
//       totalBooklets += currentTask.totalBooklets;
//       completedBooklets += answerPdfs.length;
//     }

//     const subjectFolderDetails = await SubjectFolderModel.findOne({
//       folderName: task.subjectCode,
//     });
//     if (!subjectFolderDetails) {
//       return res.status(404).json({ message: "Subject folder not found" });
//     }

//     // Update folder details
//     subjectFolderDetails.evaluated = completedBooklets;
//     subjectFolderDetails.evaluation_pending = totalBooklets - completedBooklets;
//     await subjectFolderDetails.save();

//     // Check if all booklets are completed
//     if (completedBooklets === totalBooklets) {
//       task.status = "success";
//       await task.save();
//       return res
//         .status(200)
//         .json({ message: "Task is completed", success: true });
//     }

//     res.status(200).json({
//       message: "All images have been annotated/marked.",
//       success: true,
//     });
//   } catch (error) {
//     console.error("Error in completedBookletHandler:", error);
//     res
//       .status(500)
//       .json({ message: "Failed to complete task", error: error.message });
//   }
// }

// const completedBookletHandler = async (req, res) => {
//   try {
//     const { answerpdfid, userId } = req.params;
//     const { submitted } = req.body;

//     const taskDoc = await AnswerPdf.findById(answerpdfid)
//       .select("taskId")
//       .lean();

//     const taskId = taskDoc?.taskId;

//     console.log("taskId", taskId);

//     const taskData = await Task.findById(taskId).select("subjectCode").lean();

//     const subjectCode = taskData?.subjectCode;

//     console.log("subjectCode", subjectCode);

//     const questiondefinitionId = taskData.questiondefinitionId;

//     // 1️⃣ Get subject
//     const subject = await Subject.findOne({ code: subjectCode })
//       .select("_id")
//       .lean();

//     if (!subject) {
//       return res.status(404).json({
//         success: false,
//         message: "Subject not found",
//       });
//     }

//     // 2️⃣ Get subject-schema relation
//     const schemaRelation = await SubjectSchemaRelation.findOne({
//       subjectId: subject._id,
//     })
//       .select("schemaId")
//       .lean();

//     if (!schemaRelation) {
//       return res.status(404).json({
//         success: false,
//         message: "Schema relation not found for subject",
//       });
//     }

//     // 3️⃣ Get schema timing
//     const schemaDoc = await Schema.findById(schemaRelation.schemaId)
//       .select("minTime maxTime")
//       .lean();

//     const minTime = schemaDoc?.minTime;
//     const maxTime = schemaDoc?.maxTime;

//     console.log(minTime);
//     console.log(maxTime);

//     if (minTime == null || maxTime == null) {
//       return res.status(400).json({
//         success: false,
//         message: "Schema timing configuration missing",
//       });
//     }

//     console.log("minTime, maxTime", minTime, maxTime);

//     const effectiveTime = Math.max(minTime, submitted);

//     const efficiency = Math.max(
//       0,
//       Math.min(
//         100,
//         Math.round(((maxTime - effectiveTime) / (maxTime - minTime)) * 100),
//       ),
//     );

//     // 6️⃣ PUSH efficiency into array
//     await Task.updateOne(
//       {
//         _id: taskId,
//         userId,
//         subjectCode,
//         questiondefinitionId
//       },
//       {
//         $push: { efficiency },
//       },
//     );

//     await User.updateOne(
//       { _id: userId },
//       {
//         $push: { efficiency },
//       },
//     );

//     if (!answerpdfid) {
//       return res.status(400).json({
//         success: false,
//         message: "answerpdfid is required",
//       });
//     }

//     console.log("Starting sync for booklet:", answerpdfid);

//     const folderPath = path.join(
//       "Annotations",
//       String(userId),
//       String(answerpdfid),
//     );

//     if (!fs.existsSync(folderPath)) {
//       return res.status(404).json({
//         success: false,
//         message: "Annotations folder not found",
//       });
//     }

//     // Get all page JSON files
//     const files = fs
//       .readdirSync(folderPath)
//       .filter((file) => file.startsWith("page_") && file.endsWith(".json"));

//     let bulkOps = [];

//     for (const file of files) {
//       const pageNumber = Number(file.replace("page_", "").replace(".json", ""));
//       const filePath = path.join(folderPath, file);

//       let jsonData;

//       try {
//         jsonData = JSON.parse(fs.readFileSync(filePath, "utf8"));
//       } catch (err) {
//         console.log(`⚠ Skipping invalid JSON: ${file}`);
//         continue;
//       }

//       const annotations = jsonData.annotations || [];

//       for (const a of annotations) {
//         // Skip if required fields missing
//         if (
//           !a.id ||
//           !a.answerPdfImageId ||
//           !a.questionDefinitionId ||
//           !a.iconUrl ||
//           !a.question ||
//           !a.timeStamps
//         ) {
//           console.log("⚠ Skipping incomplete annotation:", a);
//           continue;
//         }

//         bulkOps.push({
//           updateOne: {
//             filter: { annotationId: a.id }, // custom ID
//             update: {
//               $set: {
//                 annotationId: a.id,
//                 answerPdfImageId: a.answerPdfImageId,
//                 questionDefinitionId: a.questionDefinitionId,
//                 iconUrl: a.iconUrl,
//                 question: String(a.question),
//                 timeStamps: a.timeStamps,
//                 x: String(a.x),
//                 y: String(a.y),
//                 width: String(a.width),
//                 height: String(a.height),
//                 mark: String(a.mark),
//                 comment: a.comment ?? "",
//                 answerPdfId: a.answerPdfId,
//                 page: pageNumber,
//                 updatedAt: new Date(),
//               },
//             },
//             upsert: true,
//           },
//         });
//       }
//     }

//     if (bulkOps.length > 0) {
//       await Icon.bulkWrite(bulkOps);
//       console.log(`✅ Synced ${bulkOps.length} icons`);
//     } else {
//       console.log("⚠ No annotations found.");
//     }

//     const marksFile = path.join(folderPath, "marks.json");

//     if (fs.existsSync(marksFile)) {
//       const marksJSON = JSON.parse(fs.readFileSync(marksFile, "utf8"));

//       const marksArray = marksJSON.marks || [];
//       let markOps = [];

//       for (const m of marksArray) {
//         if (
//           !m.questionDefinitionId ||
//           !m.answerPdfId ||
//           m.allottedMarks === undefined
//         ) {
//           console.log("⚠ Skipping invalid mark:", m);
//           continue;
//         }

//         markOps.push({
//           updateOne: {
//             filter: {
//               questionDefinitionId: m.questionDefinitionId,
//               answerPdfId: m.answerPdfId,
//             },
//             update: {
//               $set: {
//                 allottedMarks: Number(m.allottedMarks),
//                 timerStamps: String(m.timeStamps ?? ""),
//                 isMarked: Boolean(m.synced ?? false),
//                 updatedAt: new Date(),
//               },
//             },
//             upsert: true,
//           },
//         });
//       }

//       if (markOps.length > 0) {
//         await Marks.bulkWrite(markOps);
//         console.log(`✅ Synced ${markOps.length} marks`);
//       }
//     } else {
//       console.log("⚠ marks.json not found");
//     }

//     const answerPdfDoc = await AnswerPdf.findByIdAndUpdate(answerpdfid, questiondefinitionId {
//       status: "true",
//     });
//     console.log("✅ Updated AnswerPdf status to true");

//     const task = await Task.findById(answerPdfDoc.taskId);

//     // Process each task and update the booklet counts

//     task.totalBooklets -= 1;
//     await task.save();

//     const subjectFolderDetails = await SubjectFolderModel.findOne({
//       folderName: task.subjectCode,
//     });
//     if (!subjectFolderDetails) {
//       return res.status(404).json({ message: "Subject folder not found" });
//     }

//     // Update folder details
//     subjectFolderDetails.evaluated += 1;
//     subjectFolderDetails.evaluation_pending -= 1;
//     subjectFolderDetails.allocated -= 1;
//     await subjectFolderDetails.save();

//     // Check if all booklets are completed
//     if (task.totalBooklets === 0) {
//       task.status = "success";
//       await task.save();
//       return res
//         .status(200)
//         .json({ message: "Task is completed", success: true });
//     } else {
//       //passed to the next booklet and along with response that booklet annotations synced successfully
//       return res.status(200).json({
//         success: true,
//         message: "Booklet submitted successfully",
//         taskCompleted: false,
//         currentAnswerPdfId: answerpdfid,
//       });
//     }

//     // return res.status(200).json({
//     //   success: true,
//     //   message: "Booklet annotations synced successfully",
//     //   totalSynced: bulkOps.length,
//     //   answerPdfId: answerpdfid,
//     // });
//   } catch (error) {
//     console.error("❌ Error in completedBookletHandler:", error);
//     return res.status(500).json({
//       success: false,
//       message: error.message,
//     });
//   }
// };
const completedBookletHandler = async (req, res) => {
  try {
    const { answerpdfid, userId } = req.params;
    const { submitted, hasRemark } = req.body;

    console.log("========== COMPLETED BOOKLET START ==========");
    console.log("answerpdfid:", answerpdfid);
    console.log("userId:", userId);
    console.log("submitted:", submitted);
    console.log("hasRemark:", hasRemark);

    // ---------------------------------------------------------
    // 1. Validate request
    // ---------------------------------------------------------
    if (!answerpdfid) {
      return res.status(400).json({
        success: false,
        message: "answerpdfid is required",
      });
    }

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "userId is required",
      });
    }

    // ---------------------------------------------------------
    // 2. Get AnswerPdf -> Task
    // ---------------------------------------------------------
    console.log("🔹 Fetching AnswerPdf...");

    const taskDoc = await AnswerPdf.findById(answerpdfid)
      .select("taskId")
      .lean();

    if (!taskDoc) {
      return res.status(404).json({
        success: false,
        message: "Answer PDF not found",
      });
    }

    const taskId = taskDoc.taskId;

    console.log("taskId:", taskId);

    if (!taskId) {
      return res.status(404).json({
        success: false,
        message: "Task ID not found for this Answer PDF",
      });
    }

    // ---------------------------------------------------------
    // 3. Get Task
    // ---------------------------------------------------------
    console.log("🔹 Fetching Task...");

    const taskData = await Task.findById(taskId)
      .select(
        "subjectCode evaluatorId questiondefinitionId currentFileIndex totalBooklets"
      )
      .lean();

    if (!taskData) {
      return res.status(404).json({
        success: false,
        message: "Task not found",
      });
    }

    const userRole = await User.findById(userId)
      .select("role")
      .lean();

    if (!userRole) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    console.log("USER ROLE:", userRole);

    const subjectCode = taskData.subjectCode;

    console.log("subjectCode:", subjectCode);

    const questiondefinitionId = taskData.questiondefinitionId;

    // ---------------------------------------------------------
    // 4. Get Subject
    // ---------------------------------------------------------
    console.log("🔹 Fetching Subject...");

    const subject = await Subject.findOne({
      code: subjectCode,
    })
      .select("_id")
      .lean();

    if (!subject) {
      return res.status(404).json({
        success: false,
        message: "Subject not found",
      });
    }

    // ---------------------------------------------------------
    // 5. Get Subject Schema Relation
    // ---------------------------------------------------------
    console.log("🔹 Fetching Subject Schema Relation...");

    const schemaRelation = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    })
      .select("schemaId")
      .lean();

    if (!schemaRelation) {
      return res.status(404).json({
        success: false,
        message: "Schema relation not found for subject",
      });
    }

    // ---------------------------------------------------------
    // 6. Get Schema Timing
    // ---------------------------------------------------------
    console.log("🔹 Fetching Schema...");

    const schemaDoc = await Schema.findById(schemaRelation.schemaId)
      .select("minTime maxTime")
      .lean();

    if (!schemaDoc) {
      return res.status(404).json({
        success: false,
        message: "Schema not found",
      });
    }

    const minTime = Number(schemaDoc.minTime);
    const maxTime = Number(schemaDoc.maxTime);

    console.log("minTime:", minTime);
    console.log("maxTime:", maxTime);

    if (!Number.isFinite(minTime) || !Number.isFinite(maxTime)) {
      return res.status(400).json({
        success: false,
        message: "Invalid schema timing values",
      });
    }

    if (maxTime <= minTime) {
      return res.status(400).json({
        success: false,
        message:
          "Schema configuration error: maxTime must be greater than minTime",
      });
    }

    // ---------------------------------------------------------
    // 7. Calculate Efficiency
    // ---------------------------------------------------------
    const submittedTime = Number(submitted);

    if (!Number.isFinite(submittedTime)) {
      return res.status(400).json({
        success: false,
        message: "Invalid submitted time",
      });
    }

    const effectiveTime = Math.max(minTime, submittedTime);

    const efficiency = Math.round(
      ((maxTime - effectiveTime) / (maxTime - minTime)) * 100
    );

    console.log("Efficiency:", efficiency);

    if (!Number.isFinite(efficiency)) {
      console.error("❌ Efficiency calculation failed", {
        minTime,
        maxTime,
        submittedTime,
        effectiveTime,
      });

      return res.status(400).json({
        success: false,
        message: "Efficiency calculation failed",
      });
    }

    // ---------------------------------------------------------
    // 8. Update Task
    // ---------------------------------------------------------
    console.log("🔹 Updating Task efficiency...");

    await Task.updateOne(
      {
        _id: taskId,
        userId,
        subjectCode,
        questiondefinitionId,
      },
      {
        // Keep your existing Task update logic here if required.
        // $push: { efficiency },
      }
    );

    // ---------------------------------------------------------
    // 9. Update User Efficiency
    // ---------------------------------------------------------
    console.log("🔹 Updating User efficiency...");

    await User.updateOne(
      { _id: userId },
      {
        $push: { efficiency },
      }
    );

    // ---------------------------------------------------------
    // 10. Build Annotation Folder Path
    // ---------------------------------------------------------
    console.log("🔹 Preparing annotation folder...");

    let folderPath;

    if (userRole.role === "headevaluator") {
      folderPath = path.join(
        "Annotations",
        String(taskData.evaluatorId),
        String(answerpdfid),
        String(userId)
      );
    } else {
      folderPath = path.join(
        "Annotations",
        String(userId),
        String(answerpdfid)
      );
    }

    console.log("folderPath:", folderPath);

    if (!fs.existsSync(folderPath)) {
      return res.status(404).json({
        success: false,
        message: "Annotations folder not found",
        folderPath,
      });
    }

    // ---------------------------------------------------------
    // 11. Sync Page Annotation JSON
    // ---------------------------------------------------------
    console.log("🔹 Reading annotation files...");

    const files = fs
      .readdirSync(folderPath)
      .filter(
        (file) => file.startsWith("page_") && file.endsWith(".json")
      );

    console.log(`Found ${files.length} annotation files`);

    const bulkOps = [];

    for (const file of files) {
      const pageNumber = Number(
        file.replace("page_", "").replace(".json", "")
      );

      const filePath = path.join(folderPath, file);

      let jsonData;

      try {
        jsonData = JSON.parse(fs.readFileSync(filePath, "utf8"));
      } catch (err) {
        console.error(`⚠ Invalid JSON: ${file}`, err.message);
        continue;
      }

      const annotations = jsonData.annotations || [];

      for (const a of annotations) {
        if (
          !a.id ||
          !a.answerPdfImageId ||
          !a.questionDefinitionId ||
          !a.iconUrl ||
          !a.question ||
          !a.timeStamps
        ) {
          console.log("⚠ Skipping incomplete annotation:", a);
          continue;
        }

        bulkOps.push({
          updateOne: {
            filter: {
              annotationId: a.id,
            },
            update: {
              $set: {
                annotationId: a.id,
                answerPdfImageId: a.answerPdfImageId,
                questionDefinitionId: a.questionDefinitionId,
                iconUrl: a.iconUrl,
                question: String(a.question),
                timeStamps: a.timeStamps,
                x: String(a.x),
                y: String(a.y),
                width: String(a.width),
                height: String(a.height),
                mark: String(a.mark),
                comment: a.comment ?? "",
                answerPdfId: a.answerPdfId,
                page: pageNumber,
                updatedAt: new Date(),
              },
            },
            upsert: true,
          },
        });
      }
    }

    // ---------------------------------------------------------
    // 12. Bulk Write Icons
    // ---------------------------------------------------------
    if (bulkOps.length > 0) {
      console.log(`🔹 Saving ${bulkOps.length} icons...`);

      await Icon.bulkWrite(bulkOps);

      console.log(`✅ Synced ${bulkOps.length} icons`);
    } else {
      console.log("⚠ No annotations found.");
    }

    // ---------------------------------------------------------
    // 13. Sync Marks
    // ---------------------------------------------------------
    const marksFile = path.join(folderPath, "marks.json");

    if (fs.existsSync(marksFile)) {
      console.log("🔹 Syncing marks.json...");

      let marksJSON;

      try {
        marksJSON = JSON.parse(fs.readFileSync(marksFile, "utf8"));
      } catch (err) {
        console.error("❌ Invalid marks.json:", err);

        return res.status(400).json({
          success: false,
          message: "Invalid marks.json",
          error: err.message,
        });
      }

      const marksArray = marksJSON.marks || [];
      const markOps = [];

      for (const m of marksArray) {
        if (
          !m.questionDefinitionId ||
          !m.answerPdfId ||
          m.allottedMarks === undefined
        ) {
          console.log("⚠ Skipping invalid mark:", m);
          continue;
        }

        markOps.push({
          updateOne: {
            filter: {
              questionDefinitionId: m.questionDefinitionId,
              answerPdfId: m.answerPdfId,
            },
            update: {
              $set: {
                allottedMarks: Number(m.allottedMarks),
                timerStamps: String(m.timeStamps ?? ""),
                isMarked: Boolean(m.synced ?? false),
                updatedAt: new Date(),
              },
            },
            upsert: true,
          },
        });
      }

      if (markOps.length > 0) {
        console.log(`🔹 Saving ${markOps.length} marks...`);

        await Marks.bulkWrite(markOps);

        console.log(`✅ Synced ${markOps.length} marks`);
      }
    } else {
      console.log("⚠ marks.json not found");
    }

    // ---------------------------------------------------------
// 14. Update AnswerPdf Status
// ---------------------------------------------------------
console.log("🔹 Updating AnswerPdf status...");

console.log("answerpdfid:", answerpdfid);
console.log("questiondefinitionId:", questiondefinitionId);

// First find AnswerPdf only by ID
const existingAnswerPdf = await AnswerPdf.findById(answerpdfid).lean();

if (!existingAnswerPdf) {
  console.error("❌ AnswerPdf not found:", answerpdfid);

  return res.status(404).json({
    success: false,
    message: "AnswerPdf not found",
    answerpdfid,
  });
}

console.log("✅ AnswerPdf found");
console.log("DB questionDefinitionId:", existingAnswerPdf.questionDefinitionId);
console.log("Task questionDefinitionId:", questiondefinitionId);

// Check mismatch separately
if (
  String(existingAnswerPdf.questionDefinitionId) !==
  String(questiondefinitionId)
) {
  console.warn("⚠️ questionDefinitionId mismatch", {
    answerpdfid,
    dbQuestionDefinitionId: existingAnswerPdf.questionDefinitionId,
    taskQuestionDefinitionId: questiondefinitionId,
  });

  // IMPORTANT:
  // Do not stop the request here.
  // Update the AnswerPdf using its ID.
}

// Update AnswerPdf by ID only
const answerPdfDoc = await AnswerPdf.findByIdAndUpdate(
  answerpdfid,
  {
    $set: {
      status: "true",
      evaluatedAt: new Date(),
    },
  },
  {
    new: true,
  }
);

if (!answerPdfDoc) {
  return res.status(404).json({
    success: false,
    message: "Failed to update AnswerPdf",
    answerpdfid,
  });
}

console.log("✅ Updated AnswerPdf status to true");
console.log("Updated AnswerPdf:", answerPdfDoc._id);

    // ---------------------------------------------------------
    // 15. Get Full Task
    // ---------------------------------------------------------
    console.log("🔹 Fetching full task...");

    const task = await Task.findById(taskId);

    if (!task) {
      return res.status(404).json({
        success: false,
        message: "Task not found after AnswerPdf update",
      });
    }

    // ---------------------------------------------------------
    // 16. Check Pending Booklets
    // ---------------------------------------------------------
    console.log("🔹 Checking pending booklets...");

    const pendingExists = await AnswerPdf.exists({
      answerPdfName: answerPdfDoc.answerPdfName,
      status: "false",
    });

    console.log("pendingExists:", Boolean(pendingExists));

    if (!pendingExists) {
      await SubjectFolderModel.updateOne(
        {
          folderName: task.subjectCode,
        },
        {
          $inc: {
            evaluated: 1,
            evaluation_pending: -1,
            allocated: -1,
          },
        }
      );
    }

    // ---------------------------------------------------------
    // 17. Move To Next Booklet
    // ---------------------------------------------------------
    if (task.currentFileIndex < task.totalBooklets) {
      task.currentFileIndex += 1;
      task.status = "active";

      await task.save();

      console.log("✅ Moving to next booklet");

      return res.status(200).json({
        success: true,
        message: "Booklet submitted. Moving to next booklet.",
        taskCompleted: false,
        nextFileIndex: task.currentFileIndex,
      });
    }

    // ---------------------------------------------------------
    // 18. LAST BOOKLET
    // ---------------------------------------------------------
    if (
      task.currentFileIndex === task.totalBooklets &&
      !hasRemark
    ) {
      console.log("🔥 LAST BOOKLET COMPLETED");

      task.status = "success";
      await task.save();

      // ---------------------------------------------
      // Get evaluator / deputy head
      // ---------------------------------------------
      console.log("🔹 Fetching evaluator/deputy head...");

      const evaluator = await User.findById(userId)
        .select("deputyHead")
        .lean();

      const deputyHeadId = evaluator?.deputyHead;

      console.log("deputyHeadId:", deputyHeadId);

      // IMPORTANT:
      // Previously this branch only logged and never
      // returned a response, causing Pending requests.
      if (!deputyHeadId) {
        console.log("⚠ No deputy head assigned");

        return res.status(200).json({
          success: true,
          message:
            "All booklets completed successfully, but no deputy head is assigned for review.",
          taskCompleted: true,
          reviewAssigned: false,
        });
      }

      // ---------------------------------------------
      // Start transaction
      // ---------------------------------------------
      const session = await mongoose.startSession();

      try {
        console.log("🔹 Starting reassignment transaction...");

        session.startTransaction();

        console.log("🔥 BEFORE reassignBookletsCore");

        await reassignBookletsCore({
          fromTaskId: task._id,
          toUserId: deputyHeadId,
          transferCount: task.totalBooklets,
          reassignedBy: userId,
          taskType: "question",
          evaluatorId: userId,
          forceNewTask: true,
          session,
        });

        console.log("🔥 AFTER reassignBookletsCore");

        await session.commitTransaction();

        console.log("🔥 AUTO REASSIGN SUCCESS");

        return res.status(200).json({
          success: true,
          message: "All booklets completed and sent for review",
          taskCompleted: true,
          reviewAssigned: true,
        });
      } catch (err) {
        console.error("❌ Auto reassign failed:", err);

        // Only abort if transaction is still active
        try {
          if (session.inTransaction()) {
            await session.abortTransaction();
          }
        } catch (abortError) {
          console.error(
            "❌ Transaction abort failed:",
            abortError
          );
        }

        return res.status(500).json({
          success: false,
          message: "Auto reassignment failed",
          error: err.message,
          taskCompleted: true,
          reviewAssigned: false,
        });
      } finally {
        await session.endSession();
        console.log("🔹 Transaction session ended");
      }
    }

    // ---------------------------------------------------------
    // 19. LAST BOOKLET WITH REMARK
    // ---------------------------------------------------------
    if (
      task.currentFileIndex === task.totalBooklets &&
      hasRemark
    ) {
      console.log("🔥 LAST BOOKLET COMPLETED WITH REMARK");

      task.status = "success";
      await task.save();

      return res.status(200).json({
        success: true,
        message: "All booklets completed and sent for review",
        taskCompleted: true,
      });
    }

    // ---------------------------------------------------------
    // 20. FINAL FALLBACK RESPONSE
    // ---------------------------------------------------------
    console.log("⚠ Reached final fallback response");

    return res.status(200).json({
      success: true,
      message: "Booklet submitted successfully",
      taskCompleted: false,
      currentAnswerPdfId: answerpdfid,
    });
  } catch (error) {
    // ---------------------------------------------------------
    // GLOBAL ERROR HANDLER
    // ---------------------------------------------------------
    console.error("❌ Error in completedBookletHandler:", error);

    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message: error.message || "Internal server error",
      });
    }

    console.error(
      "⚠ Response headers already sent; cannot send error response"
    );
  }
};

const checkTaskCompletionHandler = async (req, res) => {
  const { id } = req.params;

  try {
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid task ID." });
    }

    const task = await Task.findById(id);

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    const tasks = await Task.find({ subjectCode: task.subjectCode });

    let totalBooklets = 0;
    let completedBooklets = 0;

    for (const currentTask of tasks) {
      const answerPdfs = await AnswerPdf.find({
        taskId: currentTask._id,
        status: "true",
      });
      totalBooklets += currentTask.totalBooklets;
      completedBooklets += answerPdfs.length;
    }

    const subjectFolderDetails = await SubjectFolderModel.findOne({
      folderName: task.subjectCode,
    });

    subjectFolderDetails.evaluated = completedBooklets;
    subjectFolderDetails.evaluation_pending = totalBooklets - completedBooklets;
    await subjectFolderDetails.save();

    const booklets = await AnswerPdf.find({ taskId: id, status: "false" });

    if (booklets.length === 0) {
      task.status = "success";
      await task.save();
      return res
        .status(200)
        .json({ message: "Task is completed", success: true });
    }

    return res
      .status(200)
      .json({ message: "Task is not completed", success: false });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to fetch tasks", error: error.message });
  }
};

const rejectBooklet = async (req, res) => {
  const { answerPdfId } = req.params;
  const { reason, rejectedAt } = req.body;
  try {
    if (!isValidObjectId(answerPdfId)) {
      return res.status(400).json({ message: "Invalid answerPdfId." });
    }
    await AnswerPdf.findByIdAndUpdate(answerPdfId, {
      status: "reject",
      rejectionReason: reason,
      rejectedAt: rejectedAt ? new Date(rejectedAt) : new Date(),
    });
    return res.status(200).json({ message: "Booklet rejected successfully." });
  } catch (error) {
    console.error("Error rejecting booklet:", error);
    return res
      .status(500)
      .json({ message: "Failed to reject booklet", error: error.message });
  }
};

const reviewerRejectTask = async (req, res) => {
  try {
    const { questiondefinitionId, subjectCode, reviewerid, answerPdfId } =
      req.body;

    if (!questiondefinitionId || !subjectCode || !reviewerid || !answerPdfId) {
      return res.status(400).json({
        success: false,
        message:
          "All fields are required: questiondefinitionId, subjectCode, reviewerid, answerPdfId",
      });
    }

    // 1️⃣ Update AnswerPdf status to reject
    const pdf = await AnswerPdf.findOneAndUpdate(
      {
        _id: answerPdfId,
        questiondefinitionId: questiondefinitionId,
      },
      {
        $set: {
          status: "reject",
          rejectedAt: new Date(),
        },
      },
      { new: true },
    );

    if (!pdf) {
      return res.status(404).json({
        success: false,
        message: "Answer PDF not found",
      });
    }

    // 2️⃣ Update Task status to success
    await Task.findByIdAndUpdate(pdf.taskId, {
      $set: { status: "success" },
    });

    // 3️⃣ Optional: Update subject folder counts if needed
    await SubjectFolderModel.updateOne(
      { folderName: subjectCode },
      {
        $inc: {
          evaluation_pending: -1,
        },
      },
    );

    const marks = await Marks.findOne({
      answerPdfId,
      questiondefinitionId,
    }).select("allottedMarks");

    return res.status(200).json({
      success: true,
      message: "Booklet rejected and task marked as success",
      data: {
        answerPdfId,
        pdfName: pdf.answerPdfName,
        allottedMarks: marks?.allottedMarks || 0,
      },
    });
  } catch (error) {
    console.error("Error in reviewerRejectTask:", error);
    return res.status(500).json({
      success: false,
      message: "Server error while rejecting task",
      error: error.message,
    });
  }
};

const getDataprincipalSide = async (req, res) => {
  try {
    const pdfDetails = await AnswerPdf.find({ status: "reject" })
      .select("answerPdfName taskId questiondefinitionId status assignedDate")
      .populate({
        path: "questiondefinitionId",
        select: "questionsName schemaId",
        populate: {
          path: "schemaId",
          select: "maxMarks",
        },
      })
      .lean();

    // Fetch allotted marks per PDF
    const result = await Promise.all(
      pdfDetails.map(async (pdf) => {
        const marks = await Marks.findOne({
          answerPdfId: pdf._id,
          questionDefinitionId: pdf.questiondefinitionId?._id,
        })
          .select("allottedMarks")
          .lean();

        return {
          answerPdfName: pdf.answerPdfName,
          questionName: pdf.questiondefinitionId?.questionsName || "",
          totalMarks: pdf.questiondefinitionId?.schemaId?.maxMarks || 0,
          allottedMarks: marks?.allottedMarks || 0,
          status: pdf.status,
        };
      }),
    );

    return res.status(200).json({
      status: true,
      data: result,
    });
  } catch (error) {
    console.error("Error in reviewerRejectTask:", error);
    return res.status(500).json({
      success: false,
      message: "Server error while rejecting task",
      error: error.message,
    });
  }
};

const copyFilesOnly = (source, target) => {
  if (!fs.existsSync(source)) return;

  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
  }

  const files = fs.readdirSync(source);

  for (const file of files) {
    const srcPath = path.join(source, file);
    const destPath = path.join(target, file);

    if (fs.lstatSync(srcPath).isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
};

const assignReviewerRollbackTask = async (req, res) => {
  const { assignments } = req.body;

  if (!assignments || !Array.isArray(assignments) || assignments.length === 0) {
    return res.status(400).json({ message: "No assignments provided" });
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    let totalAssigned = 0;

    for (const item of assignments) {
      const {
        reviewerId,
        subjectCode,
        questiondefinitionId,
        bookletsToAssign,
        remark,
      } = item;

      /* -------------------------------------------------------------------------- */
      /* ✅ VALIDATION */
      /* -------------------------------------------------------------------------- */
      if (
        !reviewerId ||
        !subjectCode ||
        !questiondefinitionId ||
        !Array.isArray(bookletsToAssign) ||
        bookletsToAssign.length === 0
      ) {
        throw new Error("Missing or invalid required fields");
      }

      /* -------------------------------------------------------------------------- */
      /* 🔍 FETCH PDFs */
      /* -------------------------------------------------------------------------- */
      const oldAnswerPdfs = await AnswerPdf.find({
        _id: { $in: bookletsToAssign },
        questiondefinitionId,
        status: { $in: ["true", "progress"] },
      }).session(session);

      if (oldAnswerPdfs.length !== bookletsToAssign.length) {
        throw new Error("Some AnswerPdfs are invalid or not eligible");
      }

      /* -------------------------------------------------------------------------- */
      /* 🔍 FETCH REVIEWER TASK */
      /* -------------------------------------------------------------------------- */
      const reviewerTask = await Task.findOne({
        userId: reviewerId,
        subjectCode,
        questiondefinitionId,
      }).session(session);

      if (!reviewerTask || !reviewerTask.evaluatorId) {
        throw new Error("Evaluator not found in reviewer task");
      }

      const evaluatorId = reviewerTask.evaluatorId;

      console.log("🔄 Rollback to evaluator:", evaluatorId);

      /* -------------------------------------------------------------------------- */
      /* 🗑️ DELETE REVIEWER ANNOTATIONS (CRITICAL FIX) */
      /* -------------------------------------------------------------------------- */
      for (const pdf of oldAnswerPdfs) {
        const reviewerFolderPath = path.join(
          "Annotations",
          String(reviewerId),
          String(pdf._id),
        );

        if (fs.existsSync(reviewerFolderPath)) {
          fs.rmSync(reviewerFolderPath, { recursive: true, force: true });
          console.log(`🗑️ Deleted reviewer annotations for ${pdf._id}`);
        }
      }

      /* -------------------------------------------------------------------------- */
      /* 📦 FIND / CREATE EVALUATOR TASK */
      /* -------------------------------------------------------------------------- */
      let evaluatorTask = await Task.findOne({
        userId: evaluatorId,
        subjectCode,
        questiondefinitionId,
        status: { $ne: "success" },
      }).session(session);

      if (!evaluatorTask) {
        evaluatorTask = new Task({
          subjectCode,
          userId: evaluatorId,
          questiondefinitionId,
          totalBooklets: 0,
          status: "active",
          currentFileIndex: 1,
        });

        await evaluatorTask.save({ session });
      }

      /* -------------------------------------------------------------------------- */
      /* 🔁 MOVE PDFs BACK TO EVALUATOR */
      /* -------------------------------------------------------------------------- */
      await AnswerPdf.updateMany(
        { _id: { $in: bookletsToAssign } },
        {
          $set: {
            taskId: evaluatorTask._id,
            status: "false",
            reviewerId: null,
            sentForReview: false,
            remark: remark || null,
          },
        },
        { session },
      );

      /* -------------------------------------------------------------------------- */
      /* 📊 UPDATE EVALUATOR TASK COUNT */
      /* -------------------------------------------------------------------------- */
      evaluatorTask.totalBooklets += oldAnswerPdfs.length;
      await evaluatorTask.save({ session });

      /* -------------------------------------------------------------------------- */
      /* 📊 UPDATE / DELETE REVIEWER TASK */
      /* -------------------------------------------------------------------------- */
      reviewerTask.totalBooklets -= oldAnswerPdfs.length;

      if (reviewerTask.totalBooklets <= 0) {
        await Task.deleteOne({ _id: reviewerTask._id }).session(session);
        console.log("🗑️ Reviewer task deleted (no booklets left)");
      } else {
        // ✅ FIX index mismatch here also
        if (reviewerTask.currentFileIndex > reviewerTask.totalBooklets) {
          reviewerTask.currentFileIndex = reviewerTask.totalBooklets;
        }

        await reviewerTask.save({ session });
      }

      totalAssigned += oldAnswerPdfs.length;
    }

    await session.commitTransaction();

    return res.status(200).json({
      success: true,
      message: "Rollback successful",
      assignedCount: totalAssigned,
    });
  } catch (err) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }

    console.error("❌ Rollback error:", err);

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  } finally {
    session.endSession();
  }
};

const assignReviewerRollbackBookletTask = async (req, res) => {
  const { assignments } = req.body;
  console.log("Received rollback booklet assignments:", assignments);

  if (!assignments || !Array.isArray(assignments) || assignments.length === 0) {
    return res.status(400).json({
      success: false,
      message: "No assignments provided",
    });
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    let totalAssigned = 0;

    for (const item of assignments) {
      const {
        reviewerId,
        subjectCode,
        questiondefinitionId,
        bookletsToAssign,
        remark,
      } = item;

      /* -------------------------------------------------------------------------- */
      /* ✅ DETECT FLOW */
      /* -------------------------------------------------------------------------- */

      const isBookletWise = !questiondefinitionId;

      /* -------------------------------------------------------------------------- */
      /* ✅ VALIDATION */
      /* -------------------------------------------------------------------------- */

      if (
        !reviewerId ||
        !subjectCode ||
        !Array.isArray(bookletsToAssign) ||
        bookletsToAssign.length === 0
      ) {
        throw new Error("Missing or invalid required fields");
      }

      /* ========================================================================== */
      /* 🔥 BOOKLET-WISE FLOW */
      /* ========================================================================== */

      if (isBookletWise) {
        /* ---------------------------------------------------------------------- */
        /* 🔍 FETCH BOOKLETS */
        /* ---------------------------------------------------------------------- */

        const oldBooklets = await BookletAnswerPdf.find({
          _id: { $in: bookletsToAssign },
        }).session(session);

        if (oldBooklets.length !== bookletsToAssign.length) {
          throw new Error("Some booklet PDFs are invalid");
        }

        /* ---------------------------------------------------------------------- */
        /* 🔍 FETCH REVIEWER TASK */
        /* ---------------------------------------------------------------------- */

        const reviewerTask = await BookletTask.findOne({
          userId: reviewerId,
          subjectCode,
        }).session(session);

        if (!reviewerTask || !reviewerTask.evaluatorId) {
          throw new Error("Evaluator not found in reviewer booklet task");
        }

        const evaluatorId = reviewerTask.evaluatorId;

        console.log("🔄 Rollback booklet to evaluator:", evaluatorId);

        /* ---------------------------------------------------------------------- */
        /* 🗑️ DELETE REVIEWER BOOKLET ANNOTATIONS */
        /* ---------------------------------------------------------------------- */

        for (const booklet of oldBooklets) {
          const reviewerFolderPath = path.join(
            "BookletAnnotations",
            String(reviewerId),
            String(booklet._id),
          );

          if (fs.existsSync(reviewerFolderPath)) {
            fs.rmSync(reviewerFolderPath, {
              recursive: true,
              force: true,
            });

            console.log(
              `🗑️ Deleted reviewer booklet annotations for ${booklet._id}`,
            );
          }
        }

        /* ---------------------------------------------------------------------- */
        /* 📦 FIND / CREATE EVALUATOR TASK */
        /* ---------------------------------------------------------------------- */

        let evaluatorTask = await BookletTask.findOne({
          userId: evaluatorId,
          subjectCode,
          status: { $ne: "success" },
        }).session(session);

        if (!evaluatorTask) {
          evaluatorTask = new BookletTask({
            subjectCode,
            userId: evaluatorId,
            totalBooklets: 0,
            status: "active",
            currentFileIndex: 1,
          });

          await evaluatorTask.save({ session });
        }

        /* ---------------------------------------------------------------------- */
        /* 🔁 MOVE BOOKLETS BACK TO EVALUATOR */
        /* ---------------------------------------------------------------------- */

        await BookletAnswerPdf.updateMany(
          {
            _id: { $in: bookletsToAssign },
          },
          {
            $set: {
              bookletTaskId: evaluatorTask._id,
              status: "false",
              reviewerId: null,
              sentForReview: false,
              remark: remark || null,
            },
          },
          { session },
        );

        /* ---------------------------------------------------------------------- */
        /* 📊 UPDATE EVALUATOR TASK */
        /* ---------------------------------------------------------------------- */

        evaluatorTask.totalBooklets += oldBooklets.length;

        await evaluatorTask.save({ session });

        /* ---------------------------------------------------------------------- */
        /* 📊 UPDATE REVIEWER TASK */
        /* ---------------------------------------------------------------------- */

        reviewerTask.totalBooklets -= oldBooklets.length;

        /* ---------------------------------------------------------------------- */
        /* 🔥 FIX CURRENT FILE INDEX */
        /* ---------------------------------------------------------------------- */

        if (reviewerTask.totalBooklets <= 0) {
          await BookletTask.deleteOne({
            _id: reviewerTask._id,
          }).session(session);

          console.log("🗑️ Reviewer booklet task deleted");
        } else {
          // ✅ Prevent invalid index
          if (reviewerTask.currentFileIndex > reviewerTask.totalBooklets) {
            reviewerTask.currentFileIndex = reviewerTask.totalBooklets;
          }

          // ✅ Prevent zero/negative index
          if (reviewerTask.currentFileIndex <= 0) {
            reviewerTask.currentFileIndex = 1;
          }

          await reviewerTask.save({ session });

          console.log(
            "✅ Reviewer currentFileIndex fixed:",
            reviewerTask.currentFileIndex,
          );
        }

        totalAssigned += oldBooklets.length;
      } else {
        /* ========================================================================== */
        /* ✅ QUESTION-WISE FLOW */
        /* ========================================================================== */
        const oldAnswerPdfs = await AnswerPdf.find({
          _id: { $in: bookletsToAssign },
          questiondefinitionId,
          status: { $in: ["true", "progress"] },
        }).session(session);

        if (oldAnswerPdfs.length !== bookletsToAssign.length) {
          throw new Error("Some AnswerPdfs are invalid or not eligible");
        }

        const reviewerTask = await Task.findOne({
          userId: reviewerId,
          subjectCode,
          questiondefinitionId,
        }).session(session);

        if (!reviewerTask || !reviewerTask.evaluatorId) {
          throw new Error("Evaluator not found in reviewer task");
        }

        const evaluatorId = reviewerTask.evaluatorId;

        console.log("🔄 Rollback to evaluator:", evaluatorId);

        for (const pdf of oldAnswerPdfs) {
          const reviewerFolderPath = path.join(
            "Annotations", 
            String(reviewerId),
            String(pdf._id),
          );

          if (fs.existsSync(reviewerFolderPath)) {
            fs.rmSync(reviewerFolderPath, {
              recursive: true,
              force: true,
            });

            console.log(`🗑️ Deleted reviewer annotations for ${pdf._id}`);
          }
        }

        let evaluatorTask = await Task.findOne({
          userId: evaluatorId,
          subjectCode,
          questiondefinitionId,
          status: { $ne: "success" },
        }).session(session);

        if (!evaluatorTask) {
          evaluatorTask = new Task({
            subjectCode,
            userId: evaluatorId,
            questiondefinitionId,
            totalBooklets: 0,
            status: "active",
            currentFileIndex: 1,
          });

          await evaluatorTask.save({ session });
        }

        await AnswerPdf.updateMany(
          {
            _id: { $in: bookletsToAssign },
          },
          {
            $set: {
              taskId: evaluatorTask._id,
              status: "false",
              reviewerId: null,
              sentForReview: false,
              remark: remark || null,
            },
          },
          { session },
        );

        evaluatorTask.totalBooklets += oldAnswerPdfs.length;

        await evaluatorTask.save({ session });

        reviewerTask.totalBooklets -= oldAnswerPdfs.length;

        if (reviewerTask.totalBooklets <= 0) {
          await Task.deleteOne({
            _id: reviewerTask._id,
          }).session(session);
        } else {
          if (reviewerTask.currentFileIndex > reviewerTask.totalBooklets) {
            reviewerTask.currentFileIndex = reviewerTask.totalBooklets;
          }

          if (reviewerTask.currentFileIndex <= 0) {
            reviewerTask.currentFileIndex = 1;
          }

          await reviewerTask.save({ session });
        }

        totalAssigned += oldAnswerPdfs.length;
      }
    }

    await session.commitTransaction();

    return res.status(200).json({
      success: true,
      message: "Rollback successful",
      assignedCount: totalAssigned,
    });
  } catch (err) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }

    console.error("❌ Rollback error:", err);

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  } finally {
    session.endSession();
  }
};

// 🧹 REMOVE ALL CHILD FOLDERS EXCEPT JSON FILES
const cleanChildFolders = (basePdfPath, allowedFolder) => {
  const items = fs.readdirSync(basePdfPath);

  for (const item of items) {
    const itemPath = path.join(basePdfPath, item);

    if (fs.lstatSync(itemPath).isDirectory()) {
      // ❌ delete all folders except headEvaluator
      if (item !== String(allowedFolder)) {
        fs.rmSync(itemPath, { recursive: true, force: true });
        console.log("🗑️ Removed unwanted folder:", itemPath);
      }
    }
  }
};

const assignHeadEvaluatorTask = async (req, res) => {
  const { assignments } = req.body;

  if (!assignments || !Array.isArray(assignments) || assignments.length === 0) {
    return res.status(400).json({ message: "No assignments provided" });
  }

  const session = await mongoose.startSession();

  // ✅ DEFINE HERE (LOCAL FIX)
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const baseDataDir = path.join(__dirname, "../../Annotations");

  try {
    session.startTransaction();

    const headEvaluator = await User.findOne({ role: "headevaluator" })
      .select("_id")
      .session(session);

    if (!headEvaluator) {
      throw new Error("Head Evaluator not found");
    }

    const headEvaluatorId = headEvaluator._id;

    let totalAssigned = 0;

    for (const item of assignments) {
      const { subjectCode, questiondefinitionId, bookletsToAssign } = item;

      if (
        !subjectCode ||
        !questiondefinitionId ||
        !Array.isArray(bookletsToAssign) ||
        bookletsToAssign.length === 0
      ) {
        throw new Error("Missing required fields");
      }

      const pdfs = await AnswerPdf.find({
        _id: { $in: bookletsToAssign },
        questiondefinitionId,
      }).session(session);

      if (pdfs.length !== bookletsToAssign.length) {
        throw new Error("Some PDFs not found");
      }

      const taskIds = [...new Set(pdfs.map((p) => String(p.taskId)))];

      if (taskIds.length !== 1) {
        throw new Error("PDFs belong to multiple tasks");
      }

      const sourceTask = await Task.findById(taskIds[0]).session(session);

      if (!sourceTask || !sourceTask.userId) {
        throw new Error("Evaluator not found");
      }

      const evaluatorId = sourceTask.userId;

      const headTask = new Task({
        subjectCode,
        userId: headEvaluatorId,
        evaluatorId: evaluatorId,
        questiondefinitionId,
        totalBooklets: pdfs.length,
        status: "pending",
        currentFileIndex: 1,
      });

      await headTask.save({ session });

      /* -------------------------------------------------------------------------- */
      /* 🔥 COPY FILES FIX */
      /* -------------------------------------------------------------------------- */
      for (const pdf of pdfs) {
        const basePdfPath = path.join(
          baseDataDir,
          String(evaluatorId),
          String(pdf._id),
        );

        const targetPath = path.join(basePdfPath, String(headEvaluatorId));

        console.log("📂 BASE PATH:", basePdfPath);
        console.log("📂 TARGET PATH:", targetPath);

        if (!fs.existsSync(basePdfPath)) {
          console.log("❌ Base path not found, skipping...");
          continue;
        }

        // 🔥 STEP 1: CLEAN OLD FOLDERS (IMPORTANT)
        cleanChildFolders(basePdfPath, headEvaluatorId);

        // 🔥 STEP 2: CREATE HEAD FOLDER
        if (!fs.existsSync(targetPath)) {
          fs.mkdirSync(targetPath, { recursive: true });
        }

        // 🔥 STEP 3: COPY ONLY JSON FILES
        const files = fs.readdirSync(basePdfPath);

        for (const file of files) {
          const srcPath = path.join(basePdfPath, file);
          const destPath = path.join(targetPath, file);

          if (fs.lstatSync(srcPath).isFile() && file.endsWith(".json")) {
            fs.copyFileSync(srcPath, destPath);
          }
        }
      }

      await AnswerPdf.updateMany(
        { _id: { $in: bookletsToAssign } },
        {
          $set: {
            taskId: headTask._id,
            status: "progress",
          },
        },
        { session },
      );

      sourceTask.totalBooklets -= pdfs.length;

      if (sourceTask.totalBooklets <= 0) {
        await Task.deleteOne({ _id: sourceTask._id }).session(session);
      } else {
        if (sourceTask.currentFileIndex > sourceTask.totalBooklets) {
          sourceTask.currentFileIndex = sourceTask.totalBooklets;
        }

        await sourceTask.save({ session });
      }

      totalAssigned += pdfs.length;
    }

    await session.commitTransaction();

    return res.status(200).json({
      success: true,
      message: "Assigned to Head Evaluator successfully",
      assignedCount: totalAssigned,
    });
  } catch (err) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }

    console.error("❌ Head evaluator assign error:", err);

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  } finally {
    session.endSession();
  }
};

const getReassignedbooklets = async (req, res) => {
  try {
    const { id } = req.params;
    console.log("id", id);

    const objectId = new mongoose.Types.ObjectId(id);

    const reassignments = await BookletReassignment.find({
      toTaskId: objectId,
    })
      .sort({ reassignedAt: -1 })
      .lean();

    console.log("reassignments", reassignments);
    return res.status(200).json({
      data: reassignments,
    });
  } catch (error) {
    console.error("Error in fetching data:", error);
    return res.status(500).json({
      success: false,
      message: "Server error while rejecting task",
      error: error.message,
    });
  }
};

const ChangeScannerTaskStatus = async (req, res) => {
  try {
    const { taskId, userId, folderName } = req.body;

    // Basic validation
    if (!taskId || !userId || !folderName) {
      return res.status(400).json({
        success: false,
        message: "taskId, userId and folderName are required",
      });
    }

    if (
      !mongoose.Types.ObjectId.isValid(taskId) ||
      !mongoose.Types.ObjectId.isValid(userId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid taskId or userId",
      });
    }

    // Find and update using ALL conditions
    const updatedTask = await ScannerTask.findOneAndUpdate(
      {
        _id: taskId,
        userId: userId,
        folderName: folderName,
      },
      { $set: { status: "success" } },
      { new: true },
    );

    if (!updatedTask) {
      return res.status(404).json({
        success: false,
        message: "Scanner task not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Scanner task status updated to success",
      data: updatedTask,
    });
  } catch (error) {
    console.error("Error updating scanner task status:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update scanner task status",
      error: error.message,
    });
  }
};

const rejectIrregularBooklet = async (req, res) => {
  try {
    const { questiondefinitionId, subjectCode, bookletsToAssign } = req.body;

    // ✅ Validation
    if (!questiondefinitionId || !subjectCode || !bookletsToAssign?.length) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    // ✅ Save to DB
    const newRejectEntry = new RejectBooklet({
      questiondefinitionId,
      subjectCode,
      bookletsToAssign,
    });

    const savedData = await newRejectEntry.save();

    return res.status(201).json({
      success: true,
      message: "Booklet rejected successfully",
      data: savedData,
    });
  } catch (error) {
    console.error("Reject Booklet Error:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

const getIrregularRejectedBooklets = async (req, res) => {
  try {
    const rejectData = await RejectBooklet.find();

    const finalResponse = [];

    for (const item of rejectData) {
      // ✅ Subject FIX
      const subject = await Subject.findOne({
        code: item.subjectCode,
      });

      // ✅ Question FIX
      const questionDef = await QuestionDefinition.findById(
        item.questiondefinitionId,
      );

      for (const bookletId of item.bookletsToAssign) {
        const booklet = await AnswerPdf.findById(bookletId);

        let evaluatorName = "N/A";

        // ✅ FLOW: AnswerPdf → Task → User → Name
        if (booklet?.taskId) {
          const task = await Task.findById(booklet.taskId);

          if (task?.userId) {
            const user = await User.findById(task.userId);

            // ✅ NAME instead of EMAIL
            evaluatorName = user?.name || user?.email || "N/A";
          }
        }

        finalResponse.push({
          rejectId: item._id,
          subject: subject?.name || item.subjectCode,
          bookletName: booklet?.answerPdfName || "N/A",
          questionNumber: questionDef?.questionsName || "N/A",
          evaluatorName: evaluatorName,
          rejectedAt: item.createdAt,
        });
      }
    }

    return res.status(200).json({
      success: true,
      data: finalResponse,
    });
  } catch (error) {
    console.error("Get Rejected Booklets Error:", error);
    return res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

const getSubjectPdfs = async (req, res) => {
  try {
    const { subjectCode } = req.params;

    if (!subjectCode) {
      return res.status(400).json({
        success: false,
        message: "Subject code is required.",
      });
    }

    // New folder structure:
    // opticView/{subjectCode}/
    const sourceFolder = path.join(
      process.cwd(),
      "opticView",
      subjectCode
    );

    const destinationFolder = path.join(
      process.cwd(),
      "scannedFolder",
      subjectCode
    );

    if (!fs.existsSync(sourceFolder)) {
      return res.status(404).json({
        success: false,
        message: "Source subject folder not found.",
      });
    }

    fs.mkdirSync(destinationFolder, { recursive: true });

    // Move only PDFs from subject root (ignore csv folder)
    const pdfFiles = fs.readdirSync(sourceFolder).filter((file) => {
      const filePath = path.join(sourceFolder, file);

      return (
        fs.statSync(filePath).isFile() &&
        path.extname(file).toLowerCase() === ".pdf"
      );
    });

    if (pdfFiles.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No PDF files found.",
      });
    }

    const movedFiles = [];

    for (const file of pdfFiles) {
      const sourcePath = path.join(sourceFolder, file);
      const destinationPath = path.join(destinationFolder, file);

      try {
        fs.renameSync(sourcePath, destinationPath);
      } catch (err) {
        if (err.code === "EXDEV") {
          fs.copyFileSync(sourcePath, destinationPath);
          fs.unlinkSync(sourcePath);
        } else {
          throw err;
        }
      }

      movedFiles.push(file);
    }

    return res.status(200).json({
      success: true,
      message: `${movedFiles.length} PDF(s) moved successfully.`,
      subjectCode,
      movedFiles,
    });
  } catch (error) {
    console.error("Error moving PDFs:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
      error: error.message,
    });
  }
};

const moveOmrPdfsToScannedFolder = async (req, res) => {
  try {
    const { subjectCode } = req.params;

    if (!subjectCode) {
      return res.status(400).json({
        success: false,
        message: "Subject code is required.",
      });
    }

    /* ===========================================
       FETCH LIMIT & TEMPLATE ID
    =========================================== */

    const subject = await Subject.findOne({ code: subjectCode });

    if (!subject) {
      return res.status(404).json({
        success: false,
        message: "Subject not found.",
      });
    }

    const schemaRelation = await SubjectSchemaRelation.findOne({
      subjectId: subject._id,
    });

    if (!schemaRelation) {
      return res.status(404).json({
        success: false,
        message: "Schema relation not found.",
      });
    }

    const schema = await Schema.findById(schemaRelation.schemaId);

    if (!schema) {
      return res.status(404).json({
        success: false,
        message: "Schema not found.",
      });
    }

    const numberOfPage = schema.numberOfPage;
    const templateId = schema.templateId;

    /* ===========================================
       FOLDERS
    =========================================== */

    const sourceFolder = path.join(
      process.cwd(),
      "imageBaseOmr",
      subjectCode
    );

    const destinationFolder = path.join(
      process.cwd(),
      "scannedFolder",
      subjectCode
    );

    if (!fs.existsSync(sourceFolder)) {
      return res.status(404).json({
        success: false,
        message: "Source folder not found.",
      });
    }

    fs.mkdirSync(destinationFolder, { recursive: true });

    const pdfFiles = fs.readdirSync(sourceFolder).filter((file) => {
      const filePath = path.join(sourceFolder, file);

      return (
        fs.statSync(filePath).isFile() &&
        path.extname(file).toLowerCase() === ".pdf"
      );
    });

    if (pdfFiles.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No PDF files found.",
      });
    }

    /* ===========================================
   SEND ALL PDFs TO .NET
=========================================== */

try {
  const formData = new FormData();

  for (const file of pdfFiles) {
    const filePath = path.join(sourceFolder, file);

    // Node.js v22+
    const blob = await fs.openAsBlob(filePath, {
      type: "application/pdf",
    });

    formData.append("files", blob, file);
  }

  const dotnetUrl =
    `https://26jbpk62-7300.inc1.devtunnels.ms/api/OmrProcessing/Extr&QCMili` +
    `?SubjectId=${encodeURIComponent(subjectCode)}` +
    `&limit=${numberOfPage}` +
    `&templateId=${templateId}`;

  const response = await fetch(dotnetUrl, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(
      `.NET API returned ${response.status} ${response.statusText}`
    );
  }

  console.log(`✅ Successfully uploaded ${pdfFiles.length} PDF(s) to .NET.`);
} catch (err) {
  console.error("❌ Failed to send PDFs to .NET:", err);

  return res.status(500).json({
    success: false,
    message: "Failed to upload PDFs to .NET backend.",
    error: err.message,
  });
}

    /* ===========================================
       MOVE PDFs
    =========================================== */

    const movedFiles = [];

    for (const file of pdfFiles) {
      const sourcePath = path.join(sourceFolder, file);
      const destinationPath = path.join(destinationFolder, file);

      try {
        fs.renameSync(sourcePath, destinationPath);
      } catch (err) {
        if (err.code === "EXDEV") {
          fs.copyFileSync(sourcePath, destinationPath);
          fs.unlinkSync(sourcePath);
        } else {
          throw err;
        }
      }

      movedFiles.push(file);
    }

    return res.status(200).json({
      success: true,
      message: `${movedFiles.length} PDF(s) moved successfully.`,
      subjectCode,
      movedFiles,
    });
  } catch (error) {
    console.error("Error moving OMR PDFs:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
      error: error.message,
    });
  }
};

export {
  assigningTask,
  assignQABookletTask,
  submitQABooklet,
  getQABookletTaskById,
  getQAAnswerPdfImages,
  getQATasksByUserId,
  getAllQASubmissions,
  reassignPendingBooklets,
  reassignCompletedBooklets,
  reassignBooklets,
  getUserCurrentTaskStatus,
  removeAssignedTask,
  getEvaluatorBookletMarks,
  getAssignTaskById,
  getAllAssignedTaskByUserId,
  getUsersFormanualAssign,
  getAllTaskHandler,
  updateCurrentIndex,
  getQuestionDefinitionTaskId,
  getAllTasksBasedOnSubjectCode,
  completedBookletHandler,
  checkTaskCompletionHandler,
  editTaskHandler,
  autoAssigning,
  rejectBooklet,
  getReviewerTask,
  getReviewerBookletTask,
  reviewerRejectTask,
  getDataprincipalSide,
  assignReviewerRollbackTask,
  getReassignedbooklets,
  createScannerTask,
  getAllScannerTasks,
  assignBookletWiseTask,
  getBookletTaskById,
  getBookletTasksByUser,
  startBookletTask,
  completeBookletWise,
  rejectBookletWise,
  assignHeadEvaluatorTask,
  ChangeScannerTaskStatus,
  rejectIrregularBooklet,
  getIrregularRejectedBooklets,
  assignReviewerRollbackBookletTask,
  getSubjectPdfs,
  moveOmrPdfsToScannedFolder,
};
