import fs from "fs";
import path from "path";
// import PDFDocument from "pdfkit";
import archiver from "archiver";
import csvToJson from "../../services/csvToJson.js";
import convertJSONToCSV from "../../services/jsonToCsv.js";
import Marks from "../../models/EvaluationModels/marksModel.js";
import Task from "../../models/taskModels/taskModel.js";
import User from "../../models/authModels/User.js";
import AnswerPdf from "../../models/EvaluationModels/studentAnswerPdf.js";
import QuestionDefinition from "../../models/schemeModel/questionDefinitionSchema.js";
import { __dirname } from "../../server.js";
import { isValidObjectId } from "../../services/mongoIdValidation.js";

import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { createCanvas, loadImage } from "canvas";
import pLimit from "p-limit";

// const generateResult = async (req, res) => {
//   const { subjectcode } = req.body;
//   const uploadedCsv = req.file;

//   try {
//     if (!subjectcode) {
//       return res.status(400).json({ message: "Subject code is required." });
//     }

//     if (!uploadedCsv) {
//       return res.status(400).json({ message: "No CSV file uploaded." });
//     }

//     // Create necessary folders
//     const resultFolder = path.join(__dirname, "resultFolder", subjectcode);
//     const tempFolder = path.join(__dirname, "temp");
//     if (!fs.existsSync(tempFolder))
//       fs.mkdirSync(tempFolder, { recursive: true });
//     if (!fs.existsSync(resultFolder))
//       fs.mkdirSync(resultFolder, { recursive: true });

//     // Save uploaded CSV temporarily
//     const tempCsvPath = path.join(tempFolder, uploadedCsv.originalname);
//     fs.writeFileSync(tempCsvPath, fs.readFileSync(uploadedCsv.path));

//     // Convert uploaded CSV to JSON
//     const csvData = await csvToJson(tempCsvPath);

//     // Fetch tasks and generate results
//     const tasks = await Task.find({ subjectCode: subjectcode }).populate(
//       "userId",
//       "email"
//     );
//     console.log("tasks", tasks);

//     if (tasks.length === 0) {
//       return res.status(404).json({ message: "No tasks found." });
//     }

//     // Map taskId to user email
//     const userMap = tasks.reduce((map, task) => {
//       if (task.userId && task.userId.email) {
//         map[task._id] = task.userId.email;
//       }
//       return map;
//     }, {});

//     const taskIds = tasks.map((task) => task._id);
//     const completedBooklets = await AnswerPdf.find({
//       taskId: { $in: taskIds },
//       status: true,
//     });
//     console.log("Completed Booklets:", completedBooklets.length);

//     if (completedBooklets.length === 0) {
//       return res.status(404).json({ message: "No completed booklets found." });
//     }

//     const generatingResults = await Promise.all(
//       completedBooklets.map(async (booklet) => {
//         const barcode = booklet.answerPdfName?.split("_")[0];
//         if (!barcode) {
//           return {
//             status: "false",
//             message: "Barcode name not found",
//             bookletName: booklet.answerPdfName,
//             barcode: "",
//           };
//         }

//         const marks = await Marks.find({ answerPdfId: booklet._id });
//         console.log(`Marks for booklet ${booklet.answerPdfName}:`, marks);

//         const totalMarks = marks.reduce(
//           (sum, mark) => sum + mark.allottedMarks,
//           0
//         );
//         console.log(
//           `Total marks for booklet ${booklet.answerPdfName}:`,
//           totalMarks
//         );

//         // Get evaluator's email from the userMap
//         const evaluatedBy = userMap[booklet.taskId] || "Unknown";

//         console.log("totalMarks", totalMarks, "evaluatedBy", evaluatedBy);

//         return {
//           status: "true",
//           barcode: barcode,
//           totalMarks: totalMarks,
//           evaluatedBy: evaluatedBy,
//         };
//       })
//     );

//     // Match barcodes from the CSV with generatingResults
//     const finalResults = csvData.map((row) => {
//       console.log("🔍 Checking row:", row.BARCODE);

//       const matchingResult = generatingResults.find((result) => {
//         console.log("  comparing ->", result.barcode, "with", row.BARCODE);
//         return result.barcode == row.BARCODE;
//       });
//       // console.log("barcode:", barcode, "rowBarcode:", BARCODE);

//       if (matchingResult) {
//         console.log(
//           "matchingResult:",
//           matchingResult,
//           "marks:",
//           matchingResult.totalMarks
//         );
//         return {
//           ...row,
//           MARKS: matchingResult.totalMarks,
//           EVALUATEDBY: matchingResult.evaluatedBy,
//         };
//       }
//       return {
//         ...row,
//         MARKS: "N/A",
//         EVALUATEDBY: "N/A",
//       };
//     });

//     // Convert final results to CSV
//     const newCsvData = convertJSONToCSV(finalResults);
//     if (!newCsvData) {
//       return res.status(500).json({ message: "Failed to generate CSV." });
//     }

//     const resultCsvPath = path.join(resultFolder, "result.csv");
//     fs.writeFileSync(resultCsvPath, newCsvData);

//     // Clean up temp folder
//     fs.rmSync(tempFolder, { recursive: true, force: true });

//     // Send JSON response to the frontend
//     return res.status(200).json({
//       message: "Results generated successfully.",
//       data: finalResults,
//       csvSavedPath: resultCsvPath,
//     });
//   } catch (error) {
//     console.error("Error generating results:", error);
//     return res
//       .status(500)
//       .json({ message: "Failed to generate result", error: error.message });
//   }
// };

import Schema from "../../models/schemeModel/schema.js";
import Subject from "../../models/classModel/subjectModel.js";
import CourseSchemaRelation from "../../models/subjectSchemaRelationModel/subjectSchemaRelationModel.js";
import BookletTask from "../../models/taskModels/bookletTaskModel.js";
import BookletMarks from "../../models/EvaluationModels/bookletMarksModel.js";
import BookletAnswerPdf from "../../models/EvaluationModels/bookletAnswerPdfModel.js";
import BookletReassignment from "../../models/taskModels/bookletReassignmentModel.js";

const generateResult = async (req, res) => {
  const { subjectcode } = req.body;
  const uploadedCsv = req.file;

  console.log("--------------------------------------------------");
  console.log("🚀 RESULT GENERATION STARTED");
  console.log("📘 Subject Code:", subjectcode);
  console.log("--------------------------------------------------");

  let tempFolder = null;

  try {
    if (!subjectcode) {
      return res.status(400).json({
        message: "Subject code is required.",
      });
    }

    if (!uploadedCsv) {
      return res.status(400).json({
        message: "No CSV file uploaded.",
      });
    }

    /* ============================================================
       CREATE REQUIRED FOLDERS
    ============================================================ */

    const resultFolder = path.join(__dirname, "resultFolder", subjectcode);

    tempFolder = path.join(__dirname, "temp");

    if (!fs.existsSync(tempFolder)) {
      fs.mkdirSync(tempFolder, {
        recursive: true,
      });
    }

    if (!fs.existsSync(resultFolder)) {
      fs.mkdirSync(resultFolder, {
        recursive: true,
      });
    }

    /* ============================================================
       SAVE CSV TEMPORARILY
    ============================================================ */

    const tempCsvPath = path.join(tempFolder, uploadedCsv.originalname);

    fs.writeFileSync(tempCsvPath, fs.readFileSync(uploadedCsv.path));

    const csvData = await csvToJson(tempCsvPath);

    if (!csvData || !csvData.length) {
      fs.rmSync(tempFolder, {
        recursive: true,
        force: true,
      });

      return res.status(400).json({
        message: "Uploaded CSV is empty.",
      });
    }

    console.log("📄 CSV Rows:", csvData.length);

    /* ============================================================
       SUBJECT
    ============================================================ */

    const subject = await Subject.findOne({
      code: subjectcode,
    });

    if (!subject) {
      fs.rmSync(tempFolder, {
        recursive: true,
        force: true,
      });

      return res.status(404).json({
        message: "Subject not found.",
      });
    }

    /* ============================================================
       SUBJECT → SCHEMA RELATION
    ============================================================ */

    const relation = await CourseSchemaRelation.findOne({
      subjectId: subject._id,
    });

    if (!relation) {
      fs.rmSync(tempFolder, {
        recursive: true,
        force: true,
      });

      return res.status(404).json({
        message: "Schema relation not found.",
      });
    }

    /* ============================================================
       SCHEMA
    ============================================================ */

    const schema = await Schema.findById(relation.schemaId);

    if (!schema) {
      fs.rmSync(tempFolder, {
        recursive: true,
        force: true,
      });

      return res.status(404).json({
        message: "Schema not found.",
      });
    }

    console.log("📊 Schema Type:", schema.schemaType);

    /* ============================================================
       QUESTION-WISE
    ============================================================ */

    if (schema.schemaType === "question_wise") {
      return generateQuestionWiseResult({
        subjectcode,
        csvData,
        schema,
        resultFolder,
        tempFolder,
        res,
      });
    }

    /* ============================================================
       BOOKLET-WISE

       IMPORTANT:
       DO NOT CHANGE YOUR EXISTING
       BOOKLET-WISE FUNCTION.
    ============================================================ */

    if (schema.schemaType === "booklet_wise") {
      return generateBookletWiseResult({
        subjectcode,
        csvData,
        schema,
        resultFolder,
        tempFolder,
        res,
      });
    }

    fs.rmSync(tempFolder, {
      recursive: true,
      force: true,
    });

    return res.status(400).json({
      message: `Unsupported schema type: ${schema.schemaType}`,
    });
  } catch (error) {
    console.error("❌ RESULT GENERATION ERROR:", error);

    if (tempFolder && fs.existsSync(tempFolder)) {
      fs.rmSync(tempFolder, {
        recursive: true,
        force: true,
      });
    }

    return res.status(500).json({
      message: "Failed to generate result.",
      error: error.message,
    });
  }
};

/* ================================================================= */
/* ================================================================= */
/*                    QUESTION-WISE RESULT                          */
/* ================================================================= */
/* ================================================================= */

const generateQuestionWiseResult = async ({
  subjectcode,
  csvData,
  schema,
  resultFolder,
  tempFolder,
  res,
}) => {
  console.log("==================================================");
  console.log("🚀 QUESTION-WISE RESULT GENERATION");
  console.log("📘 Subject:", subjectcode);
  console.log("==================================================");

  try {
    /* ============================================================
       1. SCHEMA CONFIGURATION
    ============================================================ */

    const totalQuestions = Number(schema.totalQuestions) || 0;
    const minimumMarks = Number(schema.minMarks) || 0;
    const configuredGraceMarks = Number(schema.graceMarks) || 0;

    if (!totalQuestions) {
      fs.rmSync(tempFolder, { recursive: true, force: true });

      return res.status(400).json({
        message: "Total questions is not configured in schema.",
      });
    }

    /* ============================================================
       2. HELPERS
    ============================================================ */

    const normalizeBarcode = (value) => {
      if (value === null || value === undefined) return "";

      let barcode = String(value)
        .trim()
        .replace(/\.pdf$/i, "")
        .trim();

      // Question-wise files can be barcode_1.pdf, barcode_2.pdf.
      if (barcode.includes("_")) {
        barcode = barcode.split("_")[0];
      }

      return barcode.trim();
    };

    const normalizeUserId = (value) => {
      if (!value) return null;
      return value.toString();
    };

    /* ============================================================
       3. GET QUESTION-WISE TASKS
    ============================================================ */

    const tasks = await Task.find({
      subjectCode: subjectcode,
    }).lean();

    if (!tasks.length) {
      fs.rmSync(tempFolder, { recursive: true, force: true });

      return res.status(404).json({
        message: "No question-wise tasks found.",
      });
    }

    console.log("📚 Question-wise Tasks:", tasks.length);

    const taskMap = {};
    const taskIds = [];
    const userIds = new Set();

    for (const task of tasks) {
      const taskId = task._id.toString();

      taskMap[taskId] = task;
      taskIds.push(task._id);

      if (task.userId) {
        userIds.add(task.userId.toString());
      }

      if (task.evaluatorId) {
        userIds.add(task.evaluatorId.toString());
      }
    }

    /* ============================================================
       4. GET REASSIGNMENT HISTORY

       Same reassignment approach as booklet-wise flow.
    ============================================================ */

    const reassignmentRecords = await BookletReassignment.find({
      subjectCode: subjectcode,
    })
      .sort({
        reassignedAt: -1,
        createdAt: -1,
      })
      .lean();

    console.log("🔄 Reassignment Records:", reassignmentRecords.length);

    const reassignmentMap = {};

    for (const record of reassignmentRecords) {
      const transferredNames = Array.isArray(record.transferredPdfNames)
        ? record.transferredPdfNames
        : [];

      for (const pdfName of transferredNames) {
        const barcode = normalizeBarcode(pdfName);

        if (!barcode) continue;

        // Keep the latest reassignment record.
        if (!reassignmentMap[barcode]) {
          reassignmentMap[barcode] = record;
        }
      }

      if (record.fromUserId) {
        userIds.add(record.fromUserId.toString());
      }

      if (record.toUserId) {
        userIds.add(record.toUserId.toString());
      }
    }

    /* ============================================================
       5. GET USERS
    ============================================================ */

    const users = await User.find({
      _id: {
        $in: Array.from(userIds),
      },
    })
      .select("_id name email role")
      .lean();

    const userMap = {};

    for (const user of users) {
      userMap[user._id.toString()] = user;
    }

    /* ============================================================
       6. GET QUESTION-WISE ANSWER PDFs
    ============================================================ */

    const answerPdfs = await AnswerPdf.find({
      taskId: {
        $in: taskIds,
      },
      status: true,
    }).lean();

    if (!answerPdfs.length) {
      fs.rmSync(tempFolder, { recursive: true, force: true });

      return res.status(404).json({
        message: "No evaluated question-wise booklets found.",
      });
    }

    console.log("📄 Answer PDFs:", answerPdfs.length);

    /* ============================================================
       7. READ QUESTION-WISE ANNOTATIONS

       IMPORTANT:

       Question-wise:
       Annotations/
          userId/
             answerPdfId/
                marks.json

       Do not use BookletAnnotations here.
    ============================================================ */

    const readMarksData = (userId, answerPdfId) => {
      if (!userId || !answerPdfId) {
        return null;
      }

      const marksDataPath = path.join(
        "Annotations",
        String(userId),
        String(answerPdfId),
        "marks.json",
      );

      if (!fs.existsSync(marksDataPath)) {
        return null;
      }

      try {
        const marksJson = JSON.parse(fs.readFileSync(marksDataPath, "utf8"));

        const marksArray = Array.isArray(marksJson?.marks)
          ? marksJson.marks
          : [];

        if (!marksArray.length) {
          return null;
        }

        return {
          userId: String(userId),
          marks: marksArray,
          path: marksDataPath,
        };
      } catch (error) {
        console.error(
          "❌ Failed reading question-wise marks:",
          marksDataPath,
          error.message,
        );

        return null;
      }
    };

    /* ============================================================
       8. BUILD QUESTION MARKS
    ============================================================ */

    const buildQuestionMarks = (marksData) => {
      const questionMarks = {};

      for (let q = 1; q <= totalQuestions; q++) {
        questionMarks[`Q${q}`] = 0;
      }

      if (!Array.isArray(marksData)) {
        return questionMarks;
      }

      for (const mark of marksData) {
        if (!mark) continue;

        const questionName = String(
          mark.question ?? mark.questionsName ?? "",
        ).trim();

        if (!questionName) continue;

        const questionNumber = Number(questionName);

        if (
          !Number.isInteger(questionNumber) ||
          questionNumber < 1 ||
          questionNumber > totalQuestions
        ) {
          continue;
        }

        questionMarks[`Q${questionNumber}`] = Number(mark.allottedMarks) || 0;
      }

      return questionMarks;
    };

    /* ============================================================
       9. CALCULATE RESULT
    ============================================================ */

    const calculateResult = (questionMarks) => {
      let totalMarks = 0;

      for (let q = 1; q <= totalQuestions; q++) {
        totalMarks += Number(questionMarks[`Q${q}`]) || 0;
      }

      let graceMarks = 0;

      if (totalMarks < minimumMarks) {
        if (totalMarks + configuredGraceMarks >= minimumMarks) {
          graceMarks = configuredGraceMarks;
        }
      }

      return {
        totalMarks,
        graceMarks,
        finalTotalMarks: totalMarks + graceMarks,
      };
    };

    /* ============================================================
       10. PROCESS ALL QUESTION-WISE PDFs

       IMPORTANT:

       Multiple PDFs can belong to the same barcode.

       Therefore, consolidate all questions under one barcode.

       Evaluator and reviewer marks are maintained separately.
    ============================================================ */

    const resultMap = new Map();

    for (const pdf of answerPdfs) {
      try {
        const task = taskMap[pdf.taskId?.toString()];

        if (!task) continue;

        const barcode = normalizeBarcode(pdf.answerPdfName);

        if (!barcode) continue;

        const currentUserId = normalizeUserId(task.userId);

        const currentUser = currentUserId ? userMap[currentUserId] : null;

        const currentRole = String(currentUser?.role || "").toLowerCase();

        const reassignment = reassignmentMap[barcode];

        /* --------------------------------------------------------
           INITIALIZE BARCODE RESULT
        -------------------------------------------------------- */

        if (!resultMap.has(barcode)) {
          const evaluatorQuestionMarks = {};
          const reviewerQuestionMarks = {};

          for (let q = 1; q <= totalQuestions; q++) {
            evaluatorQuestionMarks[`Q${q}`] = 0;
            reviewerQuestionMarks[`Q${q}`] = 0;
          }

          resultMap.set(barcode, {
            evaluatorQuestionMarks,
            reviewerQuestionMarks,

            evaluatorEmails: new Set(),
            reviewerEmails: new Set(),

            evaluatorEvaluated: false,
            reviewerEvaluated: false,
          });
        }

        const result = resultMap.get(barcode);

        /* --------------------------------------------------------
           IDENTIFY EVALUATOR AND REVIEWER

           Same role and reassignment logic as booklet-wise.
        -------------------------------------------------------- */

        let evaluatorId = normalizeUserId(pdf.evaluatorId);

        if (!evaluatorId && task.evaluatorId) {
          evaluatorId = normalizeUserId(task.evaluatorId);
        }

        let reviewerId = null;

        if (reassignment) {
          const fromUserId = normalizeUserId(reassignment.fromUserId);

          const toUserId = normalizeUserId(reassignment.toUserId);

          const fromUser = fromUserId ? userMap[fromUserId] : null;

          const toUser = toUserId ? userMap[toUserId] : null;

          const fromRole = String(fromUser?.role || "").toLowerCase();

          const toRole = String(toUser?.role || "").toLowerCase();

          if (
            toRole === "reviewer" ||
            String(reassignment.transferType || "")
              .toLowerCase()
              .includes("review")
          ) {
            if (!evaluatorId) {
              evaluatorId = fromUserId;
            }

            reviewerId = toUserId;
          }

          if (currentRole === "reviewer") {
            reviewerId = currentUserId;

            if (!evaluatorId) {
              evaluatorId = fromUserId;
            }
          }

          if (fromRole === "reviewer" && toRole !== "reviewer") {
            if (currentUserId === toUserId) {
              evaluatorId = currentUserId;
            }

            reviewerId = null;
          }
        }

        /* --------------------------------------------------------
           CURRENT TASK ROLE
        -------------------------------------------------------- */

        if (currentRole === "reviewer") {
          reviewerId = currentUserId;

          if (!evaluatorId && task.evaluatorId) {
            evaluatorId = normalizeUserId(task.evaluatorId);
          }
        } else if (currentRole === "evaluator" && !evaluatorId) {
          evaluatorId = currentUserId;
        } else if (!evaluatorId && currentUserId && !reviewerId) {
          evaluatorId = currentUserId;
        }

        if (evaluatorId && reviewerId && evaluatorId === reviewerId) {
          reviewerId = null;
        }

        /* --------------------------------------------------------
           READ EVALUATOR ANNOTATIONS

           First use identified evaluator.
           If unavailable, fall back to current task user
           when the current user is not a reviewer.
        -------------------------------------------------------- */

        let evaluatorMarksData = null;

        if (evaluatorId) {
          evaluatorMarksData = readMarksData(evaluatorId, pdf._id);
        }

        if (
          !evaluatorMarksData &&
          currentUserId &&
          currentRole !== "reviewer"
        ) {
          evaluatorMarksData = readMarksData(currentUserId, pdf._id);

          if (evaluatorMarksData) {
            evaluatorId = currentUserId;
          }
        }

        /* --------------------------------------------------------
           READ REVIEWER ANNOTATIONS
        -------------------------------------------------------- */

        let reviewerMarksData = null;

        if (reviewerId) {
          reviewerMarksData = readMarksData(reviewerId, pdf._id);
        }

        /* --------------------------------------------------------
           EVALUATOR MARKS

           Merge marks across all PDFs belonging to this barcode.
        -------------------------------------------------------- */

        if (evaluatorMarksData && evaluatorMarksData.marks.length) {
          const evaluatorQuestionMarks = buildQuestionMarks(
            evaluatorMarksData.marks,
          );

          let hasValidMarks = false;

          for (let q = 1; q <= totalQuestions; q++) {
            const key = `Q${q}`;

            const matchingMark = evaluatorMarksData.marks.find((mark) => {
              const questionNumber = Number(
                String(mark?.question ?? mark?.questionsName ?? "").trim(),
              );

              return questionNumber === q;
            });

            if (matchingMark) {
              result.evaluatorQuestionMarks[key] = evaluatorQuestionMarks[key];

              hasValidMarks = true;
            }
          }

          if (hasValidMarks) {
            result.evaluatorEvaluated = true;

            const email = evaluatorId ? userMap[evaluatorId]?.email : "";

            if (email) {
              result.evaluatorEmails.add(email);
            }
          }
        }

        /* --------------------------------------------------------
           REVIEWER MARKS

           Reviewer marks are merged separately.
           They take priority over evaluator marks.
        -------------------------------------------------------- */

        if (reviewerMarksData && reviewerMarksData.marks.length) {
          const reviewerQuestionMarks = buildQuestionMarks(
            reviewerMarksData.marks,
          );

          let hasValidMarks = false;

          for (let q = 1; q <= totalQuestions; q++) {
            const key = `Q${q}`;

            const matchingMark = reviewerMarksData.marks.find((mark) => {
              const questionNumber = Number(
                String(mark?.question ?? mark?.questionsName ?? "").trim(),
              );

              return questionNumber === q;
            });

            if (matchingMark) {
              result.reviewerQuestionMarks[key] = reviewerQuestionMarks[key];

              hasValidMarks = true;
            }
          }

          if (hasValidMarks) {
            result.reviewerEvaluated = true;

            const email = reviewerId ? userMap[reviewerId]?.email : "";

            if (email) {
              result.reviewerEmails.add(email);
            }
          }
        }
      } catch (pdfError) {
        console.error(
          "❌ Error processing question-wise PDF:",
          pdf?.answerPdfName,
          pdfError.message,
        );
      }
    }

    console.log("📊 Consolidated Barcode Results:", resultMap.size);

    /* ============================================================
       11. FINAL RESULT CALCULATION

       Reviewer has priority only when reviewer actually evaluated.
    ============================================================ */

    for (const [barcode, result] of resultMap.entries()) {
      const evaluatorResult = calculateResult(result.evaluatorQuestionMarks);

      const reviewerResult = calculateResult(result.reviewerQuestionMarks);

      const reviewerEvaluated = result.reviewerEvaluated;

      const finalResult = reviewerEvaluated ? reviewerResult : evaluatorResult;

      const finalQuestionMarks = reviewerEvaluated
        ? result.reviewerQuestionMarks
        : result.evaluatorQuestionMarks;

      result.evaluatorGraceMarks = evaluatorResult.graceMarks;

      result.evaluatorTotalMarks = evaluatorResult.finalTotalMarks;

      result.reviewerGraceMarks = reviewerResult.graceMarks;

      result.reviewerTotalMarks = reviewerResult.finalTotalMarks;

      result.finalGraceMarks = finalResult.graceMarks;

      result.finalTotalMarks = finalResult.finalTotalMarks;

      result.finalQuestionMarks = finalQuestionMarks;
    }

    /* ============================================================
       12. CHECK REVIEWER EVALUATION
    ============================================================ */

    const hasAnyReviewerEvaluation = Array.from(resultMap.values()).some(
      (result) => result.reviewerEvaluated,
    );

    console.log("👤 Reviewer Evaluation Present:", hasAnyReviewerEvaluation);

    /* ============================================================
       13. MERGE WITH CSV

       Exactly one output row per unique CSV barcode.
    ============================================================ */

    const finalResults = [];
    const processedBarcodes = new Set();

    let serialNumber = 1;

    for (const row of csvData) {
      const rawBarcode = row.BARCODE ?? row.Barcode ?? row.barcode ?? "";

      const barcode = normalizeBarcode(rawBarcode);

      if (!barcode) continue;

      if (processedBarcodes.has(barcode)) {
        console.log("⚠ Duplicate CSV barcode skipped:", barcode);

        continue;
      }

      processedBarcodes.add(barcode);

      const matchingResult = resultMap.get(barcode);

      const resultRow = {
        SN: row.SN ?? row.SNO ?? serialNumber,

        BARCODE: rawBarcode,

        ROLL_NO: row.ROLL_NO ?? row.Roll_No ?? "",

        COURSE_CODE: row.COURSE_CODE ?? row.Course_code ?? subjectcode,
      };

      /* --------------------------------------------------------
         NO EVALUATION
      -------------------------------------------------------- */

      if (!matchingResult || !matchingResult.evaluatorEvaluated) {
        resultRow.Evaluator = "";

        for (let q = 1; q <= totalQuestions; q++) {
          resultRow[`Q${q}`] = "N/A";
          resultRow[`Evaluator_Q${q}`] = "N/A";
        }

        resultRow.Evaluator_Grace_marks = "N/A";
        resultRow.Evaluator_Total_Marks = "N/A";

        if (hasAnyReviewerEvaluation) {
          resultRow.Reviewer = "";

          for (let q = 1; q <= totalQuestions; q++) {
            resultRow[`Reviewer_Q${q}`] = "N/A";
          }

          resultRow.Reviewer_Grace_marks = "N/A";
          resultRow.Reviewer_Total_Marks = "N/A";
          resultRow.Reviewer_Evaluated = "No";
        }

        resultRow.Evaluator_Evaluated = "No";
        resultRow.Grace_marks = "N/A";
        resultRow.Total_Marks = "N/A";

        serialNumber++;

        finalResults.push(resultRow);

        continue;
      }

      /* --------------------------------------------------------
         EVALUATOR
      -------------------------------------------------------- */

      resultRow.Evaluator = Array.from(matchingResult.evaluatorEmails).join(
        ", ",
      );

      resultRow.Evaluator_Evaluated = "Yes";

      /* --------------------------------------------------------
         FINAL QUESTION MARKS
      -------------------------------------------------------- */

      for (let q = 1; q <= totalQuestions; q++) {
        const key = `Q${q}`;

        resultRow[key] = matchingResult.finalQuestionMarks[key] ?? 0;
      }

      /* --------------------------------------------------------
         EVALUATOR QUESTION MARKS
      -------------------------------------------------------- */

      for (let q = 1; q <= totalQuestions; q++) {
        const key = `Q${q}`;

        resultRow[`Evaluator_${key}`] =
          matchingResult.evaluatorQuestionMarks[key] ?? 0;
      }

      resultRow.Evaluator_Grace_marks = matchingResult.evaluatorGraceMarks;

      resultRow.Evaluator_Total_Marks = matchingResult.evaluatorTotalMarks;

      /* --------------------------------------------------------
         REVIEWER
      -------------------------------------------------------- */

      if (hasAnyReviewerEvaluation) {
        if (matchingResult.reviewerEvaluated) {
          resultRow.Reviewer = Array.from(matchingResult.reviewerEmails).join(
            ", ",
          );

          resultRow.Reviewer_Evaluated = "Yes";

          for (let q = 1; q <= totalQuestions; q++) {
            const key = `Q${q}`;

            resultRow[`Reviewer_${key}`] =
              matchingResult.reviewerQuestionMarks[key] ?? 0;
          }

          resultRow.Reviewer_Grace_marks = matchingResult.reviewerGraceMarks;

          resultRow.Reviewer_Total_Marks = matchingResult.reviewerTotalMarks;
        } else {
          resultRow.Reviewer = "";
          resultRow.Reviewer_Evaluated = "No";

          for (let q = 1; q <= totalQuestions; q++) {
            resultRow[`Reviewer_Q${q}`] = 0;
          }

          resultRow.Reviewer_Grace_marks = 0;
          resultRow.Reviewer_Total_Marks = 0;
        }
      }

      /* --------------------------------------------------------
         FINAL TOTALS
      -------------------------------------------------------- */

      resultRow.Grace_marks = matchingResult.finalGraceMarks;

      resultRow.Total_Marks = matchingResult.finalTotalMarks;

      serialNumber++;

      finalResults.push(resultRow);
    }

    /* ============================================================
       14. CSV HEADERS
    ============================================================ */

    const headers = ["SN", "BARCODE", "ROLL_NO", "COURSE_CODE", "Evaluator"];

    for (let q = 1; q <= totalQuestions; q++) {
      headers.push(`Q${q}`);
    }

    for (let q = 1; q <= totalQuestions; q++) {
      headers.push(`Evaluator_Q${q}`);
    }

    headers.push("Evaluator_Grace_marks", "Evaluator_Total_Marks");

    if (hasAnyReviewerEvaluation) {
      headers.push("Reviewer");

      for (let q = 1; q <= totalQuestions; q++) {
        headers.push(`Reviewer_Q${q}`);
      }

      headers.push("Reviewer_Grace_marks", "Reviewer_Total_Marks");
    }

    headers.push("Grace_marks", "Total_Marks");

    /* ============================================================
       15. CSV ESCAPE
    ============================================================ */

    const escapeCsvValue = (value) => {
      if (value === null || value === undefined) {
        return "";
      }

      const stringValue = String(value);

      if (
        stringValue.includes(",") ||
        stringValue.includes('"') ||
        stringValue.includes("\n")
      ) {
        return `"${stringValue.replace(/"/g, '""')}"`;
      }

      return stringValue;
    };

    /* ============================================================
       16. GENERATE CSV
    ============================================================ */

    const csvLines = [];

    csvLines.push(headers.map(escapeCsvValue).join(","));

    for (const resultRow of finalResults) {
      csvLines.push(
        headers.map((header) => escapeCsvValue(resultRow[header])).join(","),
      );
    }

    const csvOutput = csvLines.join("\n");

    /* ============================================================
       17. SAVE RESULT
    ============================================================ */

    const resultCsvPath = path.join(resultFolder, "result.csv");

    fs.writeFileSync(resultCsvPath, csvOutput, "utf8");

    /* ============================================================
       18. CLEAN TEMP
    ============================================================ */

    fs.rmSync(tempFolder, {
      recursive: true,
      force: true,
    });

    console.log("==================================================");
    console.log("🎉 QUESTION-WISE RESULT GENERATED SUCCESSFULLY");
    console.log("📁 Result Path:", resultCsvPath);
    console.log("📊 Students:", finalResults.length);
    console.log("📊 Questions:", totalQuestions);
    console.log("👤 Reviewer Included:", hasAnyReviewerEvaluation);
    console.log("==================================================");

    /* ============================================================
       19. RESPONSE
    ============================================================ */

    return res.status(200).json({
      message: "Question-wise results generated successfully.",

      data: finalResults,

      csvSavedPath: resultCsvPath,

      schemaType: schema.schemaType,

      totalQuestions,

      minimumMarks,

      configuredGraceMarks,

      reviewerIncluded: hasAnyReviewerEvaluation,
    });
  } catch (error) {
    console.error("❌ QUESTION-WISE RESULT ERROR:", error);

    try {
      if (tempFolder && fs.existsSync(tempFolder)) {
        fs.rmSync(tempFolder, {
          recursive: true,
          force: true,
        });
      }
    } catch (cleanupError) {
      console.error("⚠ Failed to clean temp folder:", cleanupError.message);
    }

    return res.status(500).json({
      message: "Failed to generate question-wise result.",
      error: error.message,
    });
  }
};

/* ================================================================= */
/* ================================================================= */
/*                     BOOKLET-WISE RESULT                          */
/* ================================================================= */
/* ================================================================= */

const generateBookletWiseResult = async ({
  subjectcode,
  csvData,
  schema,
  resultFolder,
  tempFolder,
  res,
}) => {
  try {
    /* ============================================================ */
    /* 1. GET BOOKLET TASKS                                         */
    /* ============================================================ */

    const bookletTasks = await BookletTask.find({
      subjectCode: subjectcode,
    }).lean();

    if (!bookletTasks.length) {
      fs.rmSync(tempFolder, {
        recursive: true,
        force: true,
      });

      return res.status(404).json({
        message: "No booklet tasks found for this subject.",
      });
    }

    console.log("📚 Booklet Tasks Found:", bookletTasks.length);

    /* ============================================================ */
    /* 2. CREATE TASK MAP                                           */
    /* ============================================================ */

    const taskMap = {};

    for (const task of bookletTasks) {
      taskMap[task._id.toString()] = task;
    }

    /* ============================================================ */
    /* 3. GET ALL BOOKLET PDFs                                      */
    /* ============================================================ */

    const taskIds = bookletTasks.map((task) => task._id);

    const booklets = await BookletAnswerPdf.find({
      bookletTaskId: {
        $in: taskIds,
      },
      status: "true",
    }).lean();

    if (!booklets.length) {
      fs.rmSync(tempFolder, {
        recursive: true,
        force: true,
      });

      return res.status(404).json({
        message: "No evaluated booklets found.",
      });
    }

    console.log("📘 Evaluated Booklets Found:", booklets.length);

    /* ============================================================ */
    /* 4. GET REASSIGNMENT HISTORY                                  */
    /* ============================================================ */

    const reassignmentRecords = await BookletReassignment.find({
      subjectCode: subjectcode,
    })
      .sort({
        reassignedAt: -1,
        createdAt: -1,
      })
      .lean();

    console.log("🔄 Reassignment Records:", reassignmentRecords.length);

    /* ============================================================ */
    /* 5. CREATE REASSIGNMENT MAP                                  */
    /* ============================================================ */

    const reassignmentMap = {};

    for (const record of reassignmentRecords) {
      const transferredNames = Array.isArray(record.transferredPdfNames)
        ? record.transferredPdfNames
        : [];

      for (const pdfName of transferredNames) {
        const barcode = String(pdfName || "")
          .replace(/\.pdf$/i, "")
          .trim();

        if (!barcode) {
          continue;
        }

        if (!reassignmentMap[barcode]) {
          reassignmentMap[barcode] = record;
        }
      }
    }

    /* ============================================================ */
    /* 6. GET USERS                                                 */
    /* ============================================================ */

    const userIds = new Set();

    for (const task of bookletTasks) {
      if (task.userId) {
        userIds.add(task.userId.toString());
      }

      if (task.evaluatorId) {
        userIds.add(task.evaluatorId.toString());
      }
    }

    for (const record of reassignmentRecords) {
      if (record.fromUserId) {
        userIds.add(record.fromUserId.toString());
      }

      if (record.toUserId) {
        userIds.add(record.toUserId.toString());
      }
    }

    const users = await User.find({
      _id: {
        $in: Array.from(userIds),
      },
    }).select("_id name email role");

    const userMap = {};

    for (const user of users) {
      userMap[user._id.toString()] = user;
    }

    /* ============================================================ */
    /* 7. HELPERS                                                   */
    /* ============================================================ */

    const normalizeUserId = (value) => {
      if (!value) {
        return null;
      }

      return value.toString();
    };

    const readMarksData = (userId, bookletId) => {
      if (!userId || !bookletId) {
        return null;
      }

      const marksDataPath = path.join(
        "BookletAnnotations",
        String(userId),
        String(bookletId),
        "marksData.json",
      );

      if (!fs.existsSync(marksDataPath)) {
        return null;
      }

      try {
        const marksJson = JSON.parse(fs.readFileSync(marksDataPath, "utf8"));

        const marksArray = Array.isArray(marksJson?.marks)
          ? marksJson.marks
          : [];

        if (!marksArray.length) {
          return null;
        }

        return {
          userId: String(userId),

          marks: marksArray,

          path: marksDataPath,
        };
      } catch (error) {
        console.error(
          "❌ Failed reading marksData:",
          marksDataPath,
          error.message,
        );

        return null;
      }
    };

    const buildQuestionMarks = (marksData, totalQuestions) => {
      const questionMarks = {};

      for (
        let questionNumber = 1;
        questionNumber <= totalQuestions;
        questionNumber++
      ) {
        questionMarks[`Q${questionNumber}`] = 0;
      }

      if (!Array.isArray(marksData)) {
        return questionMarks;
      }

      for (const mark of marksData) {
        if (!mark) {
          continue;
        }

        const questionName = String(
          mark.questionsName ?? mark.question ?? "",
        ).trim();

        if (!questionName) {
          continue;
        }

        const questionKey = `Q${questionName}`;

        if (Object.prototype.hasOwnProperty.call(questionMarks, questionKey)) {
          questionMarks[questionKey] = Number(mark.allottedMarks) || 0;
        }
      }

      return questionMarks;
    };

    const calculateResult = (questionMarks) => {
      let totalMarks = 0;

      for (
        let questionNumber = 1;
        questionNumber <= schema.totalQuestions;
        questionNumber++
      ) {
        totalMarks += Number(questionMarks[`Q${questionNumber}`]) || 0;
      }

      const minimumMarks = Number(schema.minMarks) || 0;

      const configuredGraceMarks = Number(schema.graceMarks) || 0;

      let graceMarks = 0;

      if (totalMarks < minimumMarks) {
        if (totalMarks + configuredGraceMarks >= minimumMarks) {
          graceMarks = configuredGraceMarks;
        }
      }

      const finalTotalMarks = totalMarks + graceMarks;

      return {
        totalMarks,

        graceMarks,

        finalTotalMarks,
      };
    };

    /* ============================================================ */
    /* 8. PROCESS BOOKLETS                                         */
    /* ============================================================ */

    const resultMap = {};

    for (const booklet of booklets) {
      try {
        const bookletId = booklet._id.toString();

        let barcode = String(booklet.answerPdfName || "")
          .replace(/\.pdf$/i, "")
          .trim();

        if (!barcode) {
          continue;
        }

        const task = taskMap[booklet.bookletTaskId?.toString()];

        if (!task) {
          continue;
        }

        const currentUserId = normalizeUserId(task.userId);

        const currentUser = currentUserId ? userMap[currentUserId] : null;

        const reassignment = reassignmentMap[barcode];

        let evaluatorId = null;

        let reviewerId = null;

        /* ====================================================== */
        /* BOOKLET ANSWER PDF EVALUATOR                           */
        /* ====================================================== */

        if (booklet.evaluatorId) {
          evaluatorId = normalizeUserId(booklet.evaluatorId);
        }

        /* ====================================================== */
        /* REASSIGNMENT                                           */
        /* ====================================================== */

        if (reassignment) {
          const fromUserId = normalizeUserId(reassignment.fromUserId);

          const toUserId = normalizeUserId(reassignment.toUserId);

          const fromUser = fromUserId ? userMap[fromUserId] : null;

          const toUser = toUserId ? userMap[toUserId] : null;

          const fromRole = String(fromUser?.role || "").toLowerCase();

          const toRole = String(toUser?.role || "").toLowerCase();

          if (
            toRole === "reviewer" ||
            String(reassignment.transferType || "")
              .toLowerCase()
              .includes("review")
          ) {
            if (!evaluatorId) {
              evaluatorId = fromUserId;
            }

            reviewerId = toUserId;
          }

          if (currentUser?.role?.toLowerCase() === "reviewer") {
            reviewerId = currentUserId;

            if (!evaluatorId) {
              evaluatorId = fromUserId;
            }
          }

          if (fromRole === "reviewer" && toRole !== "reviewer") {
            if (currentUserId === toUserId) {
              evaluatorId = currentUserId;
            }

            reviewerId = null;
          }
        }

        /* ====================================================== */
        /* CURRENT TASK ROLE                                      */
        /* ====================================================== */

        const currentRole = String(currentUser?.role || "").toLowerCase();

        if (currentRole === "reviewer") {
          reviewerId = currentUserId;

          if (!evaluatorId && task.evaluatorId) {
            evaluatorId = normalizeUserId(task.evaluatorId);
          }
        } else if (currentRole === "evaluator" && !evaluatorId) {
          evaluatorId = currentUserId;
        } else if (!evaluatorId && currentUserId && !reviewerId) {
          evaluatorId = currentUserId;
        }

        if (evaluatorId && reviewerId && evaluatorId === reviewerId) {
          reviewerId = null;
        }

        const evaluatorUser = evaluatorId ? userMap[evaluatorId] : null;

        const reviewerUser = reviewerId ? userMap[reviewerId] : null;

        const evaluatorEmail = evaluatorUser?.email || "";

        const reviewerEmail = reviewerUser?.email || "";

        /* ====================================================== */
        /* EVALUATOR MARKS                                        */
        /* ====================================================== */

        let evaluatorMarksData = null;

        if (evaluatorId) {
          evaluatorMarksData = readMarksData(evaluatorId, bookletId);
        }

        if (
          !evaluatorMarksData &&
          currentUserId &&
          currentRole !== "reviewer"
        ) {
          evaluatorMarksData = readMarksData(currentUserId, bookletId);

          if (evaluatorMarksData) {
            evaluatorId = currentUserId;
          }
        }

        /* ====================================================== */
        /* REVIEWER MARKS                                         */
        /* ====================================================== */

        let reviewerMarksData = null;

        if (reviewerId) {
          reviewerMarksData = readMarksData(reviewerId, bookletId);
        }

        /* ====================================================== */
        /* BUILD MARKS                                            */
        /* ====================================================== */

        const evaluatorQuestionMarks = buildQuestionMarks(
          evaluatorMarksData?.marks || [],
          schema.totalQuestions,
        );

        const reviewerQuestionMarks = buildQuestionMarks(
          reviewerMarksData?.marks || [],
          schema.totalQuestions,
        );

        /* ====================================================== */
        /* CALCULATE RESULTS                                      */
        /* ====================================================== */

        const evaluatorResult = calculateResult(evaluatorQuestionMarks);

        const reviewerResult = calculateResult(reviewerQuestionMarks);

        const reviewerEvaluated = !!(
          reviewerMarksData &&
          Array.isArray(reviewerMarksData.marks) &&
          reviewerMarksData.marks.length > 0
        );

        const evaluatorEvaluated = !!(
          evaluatorMarksData &&
          Array.isArray(evaluatorMarksData.marks) &&
          evaluatorMarksData.marks.length > 0
        );

        /* ====================================================== */
        /* FINAL RESULT                                            */
        /* ====================================================== */

        const finalQuestionMarks = reviewerEvaluated
          ? reviewerQuestionMarks
          : evaluatorQuestionMarks;

        const finalResult = reviewerEvaluated
          ? reviewerResult
          : evaluatorResult;

        /* ====================================================== */
        /* STORE RESULT                                            */
        /* ====================================================== */

        resultMap[barcode] = {
          BARCODE: barcode,

          Evaluator: evaluatorEmail,

          Reviewer: reviewerEmail,

          Evaluator_Evaluated: evaluatorEvaluated ? "Yes" : "No",

          Reviewer_Evaluated: reviewerEvaluated ? "Yes" : "No",

          evaluatorQuestionMarks,

          reviewerQuestionMarks,

          evaluatorGraceMarks: evaluatorResult.graceMarks,

          evaluatorTotalMarks: evaluatorResult.finalTotalMarks,

          reviewerGraceMarks: reviewerResult.graceMarks,

          reviewerTotalMarks: reviewerResult.finalTotalMarks,

          finalQuestionMarks,

          Grace_marks: finalResult.graceMarks,

          Total_Marks: finalResult.finalTotalMarks,

          evaluatorId: evaluatorId || "",

          reviewerId: reviewerId || "",
        };
      } catch (bookletError) {
        console.error(
          `❌ Error processing booklet ${booklet.answerPdfName}:`,
          bookletError.message,
        );
      }
    }

    /* ============================================================ */
    /* 9. MERGE WITH CSV                                           */
    /* ============================================================ */

    const finalResults = [];

    for (const row of csvData) {
      const barcode = String(row.BARCODE ?? "").trim();

      const matchingResult = resultMap[barcode];

      const resultRow = {
        SNO: row.SN ?? "",

        Barcode: barcode,

        Roll_No: row.ROLL_NO ?? "",

        Course_code: row.COURSE_CODE ?? subjectcode,

        Evaluator: matchingResult?.Evaluator ?? "",

        Reviewer: matchingResult?.Reviewer ?? "",

        Evaluator_Evaluated: matchingResult?.Evaluator_Evaluated ?? "No",

        Reviewer_Evaluated: matchingResult?.Reviewer_Evaluated ?? "No",
      };

      /* ======================================================== */
      /* EVALUATOR QUESTIONS                                      */
      /* ======================================================== */

      for (
        let questionNumber = 1;
        questionNumber <= schema.totalQuestions;
        questionNumber++
      ) {
        const questionKey = `Q${questionNumber}`;

        resultRow[`Evaluator_${questionKey}`] =
          matchingResult?.evaluatorQuestionMarks?.[questionKey] ?? 0;
      }

      /* ======================================================== */
      /* REVIEWER QUESTIONS                                       */
      /* ======================================================== */

      for (
        let questionNumber = 1;
        questionNumber <= schema.totalQuestions;
        questionNumber++
      ) {
        const questionKey = `Q${questionNumber}`;

        resultRow[`Reviewer_${questionKey}`] =
          matchingResult?.reviewerQuestionMarks?.[questionKey] ?? 0;
      }

      /* ======================================================== */
      /* EVALUATOR TOTAL                                          */
      /* ======================================================== */

      resultRow.Evaluator_Grace_marks =
        matchingResult?.evaluatorGraceMarks ?? 0;

      resultRow.Evaluator_Total_Marks =
        matchingResult?.evaluatorTotalMarks ?? 0;

      /* ======================================================== */
      /* REVIEWER TOTAL                                           */
      /* ======================================================== */

      resultRow.Reviewer_Grace_marks = matchingResult?.reviewerGraceMarks ?? 0;

      resultRow.Reviewer_Total_Marks = matchingResult?.reviewerTotalMarks ?? 0;

      /* ======================================================== */
      /* FINAL                                                    */
      /* ======================================================== */

      resultRow.Grace_marks = matchingResult?.Grace_marks ?? 0;

      resultRow.Total_Marks = matchingResult?.Total_Marks ?? 0;

      finalResults.push(resultRow);
    }

    /* ============================================================ */
    /* 10. HEADERS                                                  */
    /* ============================================================ */

    const headers = [
      "SNO",
      "Barcode",
      "Roll_No",
      "Course_code",
      "Evaluator",
      "Reviewer",
      "Evaluator_Evaluated",
      "Reviewer_Evaluated",
    ];

    for (
      let questionNumber = 1;
      questionNumber <= schema.totalQuestions;
      questionNumber++
    ) {
      headers.push(`Evaluator_Q${questionNumber}`);
    }

    for (
      let questionNumber = 1;
      questionNumber <= schema.totalQuestions;
      questionNumber++
    ) {
      headers.push(`Reviewer_Q${questionNumber}`);
    }

    headers.push(
      "Evaluator_Grace_marks",
      "Evaluator_Total_Marks",
      "Reviewer_Grace_marks",
      "Reviewer_Total_Marks",
      "Grace_marks",
      "Total_Marks",
    );

    /* ============================================================ */
    /* 11. CSV                                                      */
    /* ============================================================ */

    const escapeCsvValue = (value) => {
      if (value === null || value === undefined) {
        return "";
      }

      const stringValue = String(value);

      if (
        stringValue.includes(",") ||
        stringValue.includes('"') ||
        stringValue.includes("\n")
      ) {
        return `"${stringValue.replace(/"/g, '""')}"`;
      }

      return stringValue;
    };

    const csvLines = [];

    csvLines.push(headers.map(escapeCsvValue).join(","));

    for (const resultRow of finalResults) {
      csvLines.push(
        headers.map((header) => escapeCsvValue(resultRow[header])).join(","),
      );
    }

    const csvOutput = csvLines.join("\n");

    /* ============================================================ */
    /* 12. SAVE                                                     */
    /* ============================================================ */

    const resultCsvPath = path.join(resultFolder, "result.csv");

    fs.writeFileSync(resultCsvPath, csvOutput, "utf8");

    /* ============================================================ */
    /* 13. CLEAN                                                    */
    /* ============================================================ */

    fs.rmSync(tempFolder, {
      recursive: true,
      force: true,
    });

    console.log("--------------------------------------------------");

    console.log("🎉 BOOKLET-WISE RESULT GENERATED SUCCESSFULLY");

    console.log("📁 Result Path:", resultCsvPath);

    console.log("📊 Students:", finalResults.length);

    console.log("📊 Questions:", schema.totalQuestions);

    console.log("--------------------------------------------------");

    return res.status(200).json({
      message: "Booklet-wise results generated successfully.",

      data: finalResults,

      csvSavedPath: resultCsvPath,

      schemaType: schema.schemaType,

      totalQuestions: schema.totalQuestions,

      minimumMarks: schema.minMarks,

      configuredGraceMarks: schema.graceMarks,
    });
  } catch (error) {
    console.error("❌ BOOKLET-WISE RESULT ERROR:", error);

    try {
      if (fs.existsSync(tempFolder)) {
        fs.rmSync(tempFolder, {
          recursive: true,
          force: true,
        });
      }
    } catch (cleanupError) {
      console.error("⚠ Failed to clean temp folder:", cleanupError.message);
    }

    return res.status(500).json({
      message: "Failed to generate booklet-wise result",

      error: error.message,
    });
  }
};

// async function generateQuestionWiseResult({
//   subjectcode,
//   csvData,
//   schema,
//   resultFolder,
//   tempFolder,
//   res,
// }) {
//   const totalQuestions = schema.totalQuestions;

//   /* ------------------------------------------------------------ */
//   /* 1️⃣ FETCH TASKS                                              */
//   /* ------------------------------------------------------------ */

//   const tasks = await Task.find({ subjectCode: subjectcode });

//   if (tasks.length === 0) {
//     return res.status(404).json({ message: "No tasks found." });
//   }

//   const uniqueQuestions = new Set(
//     tasks.map((t) => t.questiondefinitionId.toString()),
//   );
//   // console.log('uniqueQuestions',uniqueQuestions)

//   if (uniqueQuestions.size !== totalQuestions) {
//     return res.status(400).json({
//       message: "All questions are not assigned yet.",
//     });
//   }

//   /* ------------------------------------------------------------ */
//   /* 3️⃣ FETCH USERS (IMPORTANT OPTIMIZATION)                     */
//   /* ------------------------------------------------------------ */

//   const allUsers = await User.find().select("_id email");

//   const userMap = {};
//   allUsers.forEach((u) => {
//     userMap[u._id.toString()] = u.email;
//   });

//   /* ------------------------------------------------------------ */
//   /* 4️⃣ FETCH ANSWER PDFs                                        */
//   /* ------------------------------------------------------------ */

//   const taskIds = tasks.map((t) => t._id);

//   const allAnswerPdfs = await AnswerPdf.find({
//     taskId: { $in: taskIds },
//   });

//   if (!allAnswerPdfs.length) {
//     return res.status(404).json({ message: "No booklets found." });
//   }

//   const allAnswerPdfIds = allAnswerPdfs.map((pdf) => pdf._id);

//   /* ------------------------------------------------------------ */
//   /* 5️⃣ FETCH MARKS                                              */
//   /* ------------------------------------------------------------ */

//   const allMarks = await Marks.find({
//     answerPdfId: { $in: allAnswerPdfIds },
//   }).populate("questionDefinitionId", "questionsName");

//   /* ------------------------------------------------------------ */
//   /* 6️⃣ FILTER TASKS (ONLY USED ONES)                            */
//   /* ------------------------------------------------------------ */

//   const usedTaskIds = allAnswerPdfs.map((item) => item.taskId.toString());

//   const filteredTasks = tasks.filter((task) =>
//     usedTaskIds.includes(task._id.toString()),
//   );

//   /* ------------------------------------------------------------ */
//   /* 7️⃣ BUILD BOOKLET MAP                                        */
//   /* ------------------------------------------------------------ */

//   const bookletMap = {};

//   for (const pdf of allAnswerPdfs) {
//     const barcode = pdf.answerPdfName.replace(".pdf", "");

//     if (!bookletMap[barcode]) bookletMap[barcode] = {};

//     bookletMap[barcode][pdf.taskId.toString()] = pdf;
//   }

//   /* ------------------------------------------------------------ */
//   /* 8️⃣ FIND VALID (FULLY EVALUATED) BOOKLETS                    */
//   /* ------------------------------------------------------------ */

//   const validBarcodes = [];

//   for (const barcode in bookletMap) {
//     const taskWiseMap = bookletMap[barcode];

//     let isComplete = true;

//     for (const task of filteredTasks) {
//       const pdf = taskWiseMap[task._id.toString()];

//       if (!pdf) continue;

//       if (String(pdf.status) !== "true") {
//         isComplete = false;
//         break;
//       }

//       const marksExist = allMarks.some(
//         (m) =>
//           m.answerPdfId.toString() === pdf._id.toString() &&
//           m.questionDefinitionId._id.toString() ===
//             task.questiondefinitionId.toString(),
//       );

//       if (!marksExist) {
//         isComplete = false;
//         break;
//       }
//     }

//     if (isComplete) validBarcodes.push(barcode);
//   }
//   console.log("Valid Barcodes:", validBarcodes);
//   /* ------------------------------------------------------------ */
//   /* 9️⃣ GENERATE RESULTS                                         */
//   /* ------------------------------------------------------------ */

//   const generatingResults = validBarcodes.map((barcode) => {
//     let totalMarks = 0;
//     let questionWiseMarks = {};
//     let evaluatedBySet = new Set();

//     const taskWiseMap = bookletMap[barcode];

//     for (const task of filteredTasks) {
//       const pdf = taskWiseMap[task._id.toString()];
//       if (!pdf) continue;

//       const marks = allMarks.filter(
//         (m) => m.answerPdfId.toString() === pdf._id.toString(),
//       );

//       /* -------- MARKS CALCULATION -------- */

//       for (const mark of marks) {
//         const qName = mark.questionDefinitionId?.questionsName || "Unknown";

//         questionWiseMarks[`Q${qName}`] =
//           (questionWiseMarks[`Q${qName}`] || 0) + mark.allottedMarks;

//         totalMarks += mark.allottedMarks;
//       }

//       /* -------- ✅ FIXED EVALUATOR LOGIC -------- */

//       // let evaluatorEmail = null;

//       // // 🔥 Priority: evaluatorId (actual evaluator)
//       // if (task.evaluatorId) {
//       //   evaluatorEmail = userMap[task.evaluatorId.toString()];
//       // }

//       // // fallback: userId
//       // else if (task.userId) {
//       //   evaluatorEmail = userMap[task.userId.toString()];
//       // }

//       // if (evaluatorEmail) {
//       //   evaluatedBySet.add(evaluatorEmail);
//       // }

//       let emailsSet = new Set();

//       if (task.evaluatorId) {
//         const evaluatorEmail = userMap[task.evaluatorId.toString()];
//         if (evaluatorEmail) emailsSet.add(evaluatorEmail);
//       }

//       if (task.userId) {
//         const headEmail = userMap[task.userId.toString()];
//         if (headEmail && !emailsSet.has(headEmail)) {
//           emailsSet.add(headEmail);
//         }
//       }

//       emailsSet.forEach((email) => evaluatedBySet.add(email));
//     }

//     return {
//       BARCODE: barcode,
//       ...questionWiseMarks,
//       MARKS: totalMarks,
//       EVALUATEDBY: Array.from(evaluatedBySet).join(", "),
//     };
//   });

//   /* ------------------------------------------------------------ */
//   /* 🔟 MERGE WITH CSV                                            */
//   /* ------------------------------------------------------------ */

//   const finalResults = csvData.map((row) => {
//     const match = generatingResults.find(
//       (r) => String(r.BARCODE).trim() === String(row.BARCODE).trim(),
//     );

//     if (match) {
//       const { BARCODE, ...resultData } = match;

//       return {
//         ...row,
//         ...resultData,
//       };
//     }

//     return {
//       ...row,
//       RESULT: "Not Fully Evaluated",
//     };
//   });

//   /* ------------------------------------------------------------ */
//   /* 1️⃣1️⃣ SAVE CSV                                               */
//   /* ------------------------------------------------------------ */

//   const newCsvData = convertJSONToCSV(finalResults);

//   const resultCsvPath = path.join(resultFolder, "result.csv");

//   fs.writeFileSync(resultCsvPath, newCsvData);

//   fs.rmSync(tempFolder, { recursive: true, force: true });

//   /* ------------------------------------------------------------ */
//   /* ✅ RESPONSE                                                   */
//   /* ------------------------------------------------------------ */

//   return res.status(200).json({
//     message: "Question-wise results generated successfully.",
//     data: finalResults,
//     csvSavedPath: resultCsvPath,
//   });
// }

// async function generateBookletWiseResult({
//   subjectcode,
//   csvData,
//   resultFolder,
//   tempFolder,
//   res,
// }) {
//   try {
//     /* -------------------------------------------- */
//     /* 1️⃣ GET ALL BOOKLET TASKS                    */
//     /* -------------------------------------------- */

//     const bookletTasks = await BookletTask.find({
//       subjectCode: subjectcode,
//     });

//     if (!bookletTasks.length) {
//       return res.status(404).json({
//         message: "No booklet tasks found",
//       });
//     }

//     /* -------------------------------------------- */
//     /* 2️⃣ GET ALL USERS                            */
//     /* -------------------------------------------- */

//     const userIds = [
//       ...new Set(bookletTasks.map((t) => t.userId?.toString()).filter(Boolean)),
//     ];

//     const users = await User.find({
//       _id: { $in: userIds },
//     }).select("_id email");

//     const userEmailMap = {};

//     users.forEach((u) => {
//       userEmailMap[u._id.toString()] = u.email;
//     });

//     /* -------------------------------------------- */
//     /* 3️⃣ GET ALL ANSWER PDFS                      */
//     /* -------------------------------------------- */

//     const taskIds = bookletTasks.map((t) => t._id);

//     const answerPdfs = await BookletAnswerPdf.find({
//       bookletTaskId: { $in: taskIds },
//     });

//     if (!answerPdfs.length) {
//       return res.status(404).json({
//         message: "No booklet answer pdfs found",
//       });
//     }

//     /* -------------------------------------------- */
//     /* 4️⃣ CREATE RESULT MAP                        */
//     /* -------------------------------------------- */

//     const bookletMap = {};

//     for (const pdf of answerPdfs) {
//       const barcode = pdf.answerPdfName.replace(".pdf", "");

//       if (!bookletMap[barcode]) {
//         bookletMap[barcode] = {};
//       }

//       const answerPdfId = pdf._id.toString();

//       /* -------------------------------------------- */
//       /* LOOP ALL USERS                               */
//       /* -------------------------------------------- */

//       for (const userId of userIds) {
//         const userEmail = userEmailMap[userId] || "Unknown";

//         const annotationFolderPath = path.join(
//           "BookletAnnotations",
//           userId,
//           answerPdfId,
//         );

//         /* -------------------------------------------- */
//         /* CHECK FOLDER EXISTS                          */
//         /* -------------------------------------------- */

//         if (!fs.existsSync(annotationFolderPath)) {
//           continue;
//         }

//         /* -------------------------------------------- */
//         /* CHECK marks.json EXISTS                      */
//         /* -------------------------------------------- */

//         const marksFilePath = path.join(annotationFolderPath, "marks.json");

//         if (!fs.existsSync(marksFilePath)) {
//           continue;
//         }

//         /* -------------------------------------------- */
//         /* READ marks.json                              */
//         /* -------------------------------------------- */

//         const marksJson = JSON.parse(fs.readFileSync(marksFilePath, "utf8"));

//         const marksArray = marksJson.marks || [];

//         if (!marksArray.length) {
//           continue;
//         }

//         /* -------------------------------------------- */
//         /* CREATE USER OBJECT                           */
//         /* -------------------------------------------- */

//         if (!bookletMap[barcode][userEmail]) {
//           bookletMap[barcode][userEmail] = {
//             TOTAL: 0,
//           };
//         }

//         /* -------------------------------------------- */
//         /* RESET TOTAL BEFORE RECALCULATING             */
//         /* -------------------------------------------- */

//         bookletMap[barcode][userEmail].TOTAL = 0;

//         /* -------------------------------------------- */
//         /* STORE QUESTION MARKS                         */
//         /* -------------------------------------------- */

//         for (const markEntry of marksArray) {
//           const qKey = `Q${markEntry.question}`;

//           const allottedMarks = Number(markEntry.allottedMarks || 0);

//           /*
//             STORE QUESTION MARKS
//           */

//           bookletMap[barcode][userEmail][qKey] = allottedMarks;

//           /*
//             CALCULATE TOTAL
//           */

//           bookletMap[barcode][userEmail].TOTAL += allottedMarks;
//         }
//       }
//     }

//     console.log("📘 FINAL BOOKLET MAP:", JSON.stringify(bookletMap, null, 2));

//     /* -------------------------------------------- */
//     /* 5️⃣ CONVERT TO CSV STRUCTURE                 */
//     /* -------------------------------------------- */

//     const results = [];

//     for (const barcode in bookletMap) {
//       const row = {
//         BARCODE: barcode,
//       };

//       const evaluators = bookletMap[barcode];

//       for (const evaluatorEmail in evaluators) {
//         const evalData = evaluators[evaluatorEmail];

//         /*
//           ADD TOTAL FIRST
//         */

//         row[`TOTAL_${evaluatorEmail}`] = evalData.TOTAL || 0;

//         /*
//           ADD QUESTION MARKS
//         */

//         for (const key in evalData) {
//           if (key === "TOTAL") continue;

//           row[`${key}_${evaluatorEmail}`] = evalData[key];
//         }
//       }

//       results.push(row);
//     }

//     console.log("📊 FINAL GENERATED RESULTS:", results);

//     /* -------------------------------------------- */
//     /* 6️⃣ MERGE WITH CSV                           */
//     /* -------------------------------------------- */

//     const finalResults = csvData.map((row) => {
//       const match = results.find(
//         (r) => String(r.BARCODE).trim() === String(row.BARCODE).trim(),
//       );

//       if (match) {
//         const { BARCODE, ...data } = match;

//         return {
//           ...row,
//           RESULT: "Evaluated",
//           ...data,
//         };
//       }

//       return {
//         ...row,
//         RESULT: "Not Evaluated",
//       };
//     });

//     /* -------------------------------------------- */
//     /* 7️⃣ GENERATE CSV                             */
//     /* -------------------------------------------- */

//     const csvOutput = convertJSONToCSV(finalResults);

//     const resultCsvPath = path.join(resultFolder, "result.csv");

//     fs.writeFileSync(resultCsvPath, csvOutput);

//     /* -------------------------------------------- */
//     /* 8️⃣ CLEAN TEMP                               */
//     /* -------------------------------------------- */

//     fs.rmSync(tempFolder, {
//       recursive: true,
//       force: true,
//     });

//     /* -------------------------------------------- */
//     /* 9️⃣ RESPONSE                                 */
//     /* -------------------------------------------- */

//     return res.status(200).json({
//       message: "Booklet-wise multi evaluator result generated successfully.",
//       csvSavedPath: resultCsvPath,
//       data: finalResults,
//     });
//   } catch (error) {
//     console.error("❌ ERROR IN RESULT GENERATION:", error);

//     return res.status(500).json({
//       message: "Failed to generate booklet-wise result",
//       error: error.message,
//     });
//   }
// }

const getPreviousResult = async (req, res) => {
  const { subjectcode } = req.query;

  try {
    if (!subjectcode) {
      return res.status(400).json({ message: "Subject code is required." });
    }

    const resultFolderPath = path.join(__dirname, "resultFolder", subjectcode);

    if (!fs.existsSync(resultFolderPath)) {
      return res
        .status(404)
        .json({ message: "No results found for this subject code." });
    }

    const files = fs.readdirSync(resultFolderPath);
    if (files.length === 0) {
      return res
        .status(404)
        .json({ message: "No results found for this subject code....." });
    }

    const results = files.map((filename) => {
      const filePath = path.join(resultFolderPath, filename);
      const stats = fs.statSync(filePath);

      return {
        filename: filename,
        time: stats.mtime.toISOString(),
      };
    });

    return res.status(200).json({ results });
  } catch (error) {
    console.error("Error retrieving previous results:", error);
    return res
      .status(500)
      .json({ message: "Failed to retrieve results", error: error.message });
  }
};

const downloadResultByName = async (req, res) => {
  const { subjectcode, filename } = req.query;

  try {
    if (!subjectcode || !filename) {
      return res
        .status(400)
        .json({ message: "Subject code and filename are required." });
    }

    const resultFolderPath = path.join(__dirname, "resultFolder", subjectcode);

    if (!fs.existsSync(resultFolderPath)) {
      return res
        .status(404)
        .json({ message: "No results found for this subject code." });
    }

    const filePath = path.join(resultFolderPath, filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: "Result file not found." });
    }

    const result = await csvToJson(filePath);

    return res.status(200).json({ result });
  } catch (error) {
    console.error("Error downloading result:", error);
    return res
      .status(500)
      .json({ message: "Failed to download result", error: error.message });
  }
};

async function createAnswerPdf(subjectCode, userId, answerPdfName) {
  try {
    const extractedBookletPath = path.join(
      "processedFolder",
      subjectCode,
      answerPdfName,
    );

    console.log("🔍 Checking PDF path:", extractedBookletPath);

    if (!fs.existsSync(extractedBookletPath)) {
      console.error("❌ PDF not found at path:", extractedBookletPath);
      return false;
    }

    const pdfBytes = fs.readFileSync(extractedBookletPath);
    const pdfDoc = await PDFDocument.load(pdfBytes);

    const totalPages = pdfDoc.getPageCount();
    console.log(`📄 Total pages in original PDF: ${totalPages}`);

    if (totalPages <= 2) {
      console.log("❌ Cannot remove pages. PDF has 2 or fewer pages.");
      return false;
    }

    const newPdf = await PDFDocument.create();

    const copiedPages = await newPdf.copyPages(
      pdfDoc,
      [...Array(totalPages - 2).keys()].map((i) => i + 2),
    );

    copiedPages.forEach((p) => newPdf.addPage(p));

    const finalBytes = await newPdf.save();
    const filePath = path.join("designedFolder", subjectCode, userId);

    if (!fs.existsSync(filePath)) {
      fs.mkdirSync(filePath, { recursive: true });
    }

    // Create subjectCode folder if missing

    const folderPath = path.join(filePath, answerPdfName);

    // Save the PDF bytes
    fs.writeFileSync(folderPath, finalBytes);

    console.log("✅ answerPdf.pdf created (first 2 pages removed)");
    return true;
  } catch (err) {
    console.error("❌ Error:", err);
    return false;
  }
}

const getCompletedBooklets = async (req, res) => {
  const { id, userId } = req.params;
  console.log("userId", userId);

  try {
    const task = await Task.findById(id)
      .where({ status: "success" })
      .select("subjectCode");

    const subjectCode = task?.subjectCode;

    const booklets = await AnswerPdf.find({ taskId: id, status: "true" });

    if (booklets.length === 0) {
      return res.status(404).json({ message: "No completed booklets found" });
    }

    const zipFiles = [];

    for (const booklet of booklets) {
      const success = await createAnswerPdf(
        subjectCode,
        userId,
        booklet.answerPdfName,
      );
      if (!success) {
        return res
          .status(500)
          .json({ message: "Failed to create answerPdf.pdf" });
      }

      const filePath = path.join(
        "designedFolder",
        subjectCode,
        userId,
        booklet.answerPdfName,
      );

      // Read the file
      const pdfBytes = fs.readFileSync(filePath);
      const pdfDoc = await PDFDocument.load(pdfBytes);

      // Read the file

      // Embed fonts once
      const fontNormal = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

      console.log("📄 Loaded answerPdf.pdf for annotations");

      const checkImg = await loadImage("check.png");
      const closeImg = await loadImage("close.png");

      async function embedImage(img) {
        const canvas = createCanvas(img.width, img.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return pdfDoc.embedPng(canvas.toBuffer());
      }

      const checkIcon = await embedImage(checkImg);
      const closeIcon = await embedImage(closeImg);

      // , --------------------------------------------------------
      // 4️⃣ DRAW ANNOTATIONS ON EVERY PAGE
      // --------------------------------------------------------
      const pageCount = pdfDoc.getPageCount();

      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        const page = pdfDoc.getPage(pageIndex);

        const { width, height } = page.getSize();
        // console.log("answerPdfId", String(booklet._id));

        const jsonPath = path.join(
          "Annotations",
          userId,
          String(booklet._id),
          `page_${pageIndex + 3}.json`,
        );

        if (!fs.existsSync(jsonPath)) {
          console.log(`⚠ No JSON for page ${pageIndex + 3}`);
          continue;
        }

        const { annotations } = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

        for (const a of annotations) {
          // --- SAFE POSITIONING ---
          let x = a.x;
          let y = a.y;

          if (x + 200 > width) x = width - 200;
          if (x < 20) x = 20;

          if (y < 60) y = 60;
          if (y > height - 60) y = height - 60;

          const icon = a.iconUrl.includes("check") ? checkIcon : closeIcon;
          const borderColor = a.iconUrl.includes("check")
            ? rgb(0, 0.6, 0)
            : rgb(1, 0, 0);

          const iconWidth = 30;
          const iconHeight = 30;

          // ⬤ ICON
          page.drawImage(icon, { x, y, width: iconWidth, height: iconHeight });

          // ⬤ Question text
          const qTextY = y - 18;
          const baseText = `Q${a.question} -> `;

          page.drawText(baseText, {
            x,
            y: qTextY,
            size: 12,
            color: rgb(0, 0, 0),
          });

          const textWidth = font.widthOfTextAtSize(baseText, 12);

          // ⬤ Circle for marks
          const circleX = x + textWidth + 10;
          const circleY = qTextY + 6;

          page.drawCircle({
            x: circleX,
            y: circleY,
            size: 10,
            borderWidth: 2,
            borderColor,
          });

          // ⭐ PERFECT CENTERED MARK NUMBER ⭐
          const markText = String(a.mark);
          const markWidth = font.widthOfTextAtSize(markText, 10);
          const markHeight = 10;

          page.drawText(markText, {
            x: circleX - markWidth / 2,
            y: circleY - markHeight / 2,
            size: 10,
            color: borderColor,
          });

          // ⬤ Date + Time
          const [datePart, timePart] = a.timeStamps.split(",");

          page.drawText(datePart.trim(), {
            x,
            y: y - 35,
            size: 10,
            color: rgb(0.3, 0.3, 0.3),
          });

          page.drawText(timePart.trim(), {
            x,
            y: y - 47,
            size: 10,
            color: rgb(0.3, 0.3, 0.3),
          });
        }
      }

      // --------------------------------------------------------
      // ⭐⭐⭐ ADD SUMMARY PAGE *BEFORE* SAVING RESULTED PDF ⭐⭐⭐
      // --------------------------------------------------------

      // 1️⃣ COLLECT SUMMARY + TOTAL MARKS
      let summaryData = [];
      let totalMarks = 0;

      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        const jsonPath = path.join(
          "Annotations",
          String(booklet._id),
          `page_${pageIndex + 3}.json`, // keep your offset if correct
        );

        if (!fs.existsSync(jsonPath)) continue;

        const { annotations } = JSON.parse(fs.readFileSync(jsonPath, "utf8"));

        const tasks = await Task.find({ subjectCode }).populate(
          "userId",
          "email",
        );

        const taskUserMap = tasks.reduce((map, t) => {
          if (t.userId && t.userId.email) {
            map[t._id.toString()] = t.userId.email;
          }
          return map;
        }, {});

        for (const a of annotations) {
          summaryData.push({
            question: `Q${a.question}`,
            marks: a.mark,
            page: pageIndex + 3,
            time: a.timeStamps || "N/A",
            evaluator: taskUserMap?.[booklet.taskId] || "N/A",
          });

          totalMarks += Number(a.mark);
        }
      }

      // 2️⃣ ADD SUMMARY PAGE AS FIRST PAGE
      const summaryPage = pdfDoc.addPage();
      const { width: sw, height: sh } = summaryPage.getSize();

      summaryPage.drawText(`Booklet Name: ${booklet.answerPdfName}`, {
        x: 50,
        y: sh - 40,
        size: 18,
        font: fontBold,
      });

      // 3️⃣ TABLE HEADERS
      const startX = 50;
      let startY = sh - 80;
      const rowHeight = 25;

      const colWidths = [100, 80, 80, 180, 150];
      const headers = ["Question", "Marks", "Page No", "Time", "Evaluator"];

      headers.forEach((header, i) => {
        const x = startX + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
        summaryPage.drawText(header, {
          x,
          y: startY,
          size: 12,
          font: fontBold,
        });
      });

      startY -= 20;

      // 4️⃣ TABLE ROWS
      summaryData.forEach((row) => {
        const values = [
          row.question,
          String(row.marks),
          String(row.page),
          row.time,
          row.evaluator,
        ];

        values.forEach((text, i) => {
          const x = startX + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
          summaryPage.drawText(text, {
            x,
            y: startY,
            size: 11,
            font: fontNormal,
          });
        });

        startY -= rowHeight;
      });

      // 5️⃣ TOTAL MARKS
      summaryPage.drawText(`Total Marks: ${totalMarks}`, {
        x: sw - 200,
        y: startY - 10,
        size: 14,
        font: fontBold,
      });

      // SAVE FINAL OUTPUT
      const finalBytes = await pdfDoc.save();
      const dirPath = path.join("resultedFolder", userId, subjectCode);

      // Create folder if not exists
      if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
      }

      // Build file path: resultedFolder/<subjectCode>/<answerPdfName>
      const resultedFilePath = path.join(
        "resultedFolder",
        subjectCode,
        booklet.answerPdfName,
      );
      fs.writeFileSync(resultedFilePath, finalBytes);

      console.log("🎉 output.pdf created with PERFECT annotations!");

      zipFiles.push({
        name: booklet.answerPdfName,
        buffer: Buffer.from(finalBytes),
      });
    }

    res.setHeader("content-type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=${subjectCode}_completedBooklets.zip`,
    );

    const archive = archiver("zip", { zlib: { level: 9 } });
    archive.pipe(res);

    for (const file of zipFiles) {
      archive.append(file.buffer, { name: file.name });
    }

    await archive.finalize();
  } catch (error) {
    console.error("Error fetching completed booklets:", error);
    res.status(500).json({
      message: "Failed to fetch and process completed booklets.",
      error: error.message,
    });
  }
};

const downloadCompletedBooklets = async (req, res) => {
  let archive = null;
  let archiveFinalized = false;

  try {
    const { subjectCode } = req.params;

    console.log("==================================================");
    console.log("📦 COMPLETED BOOKLET DOWNLOAD STARTED");
    console.log("📘 Subject:", subjectCode);
    console.log("==================================================");

    if (!subjectCode) {
      return res.status(400).json({
        message: "Subject code is required.",
      });
    }

    /* ============================================================
       1. PATH HELPERS
    ============================================================ */

    const roots = [__dirname, process.cwd()];

    const resolveExistingPath = (relativePath) => {
      for (const root of roots) {
        const fullPath = path.resolve(root, relativePath);

        if (fs.existsSync(fullPath)) {
          return fullPath;
        }
      }

      return path.resolve(process.cwd(), relativePath);
    };

    const resolveImageFolder = (folderName) => {
      const candidate = path.join("processedFolder", subjectCode, folderName);

      const fullPath = resolveExistingPath(candidate);

      return fs.existsSync(fullPath) ? fullPath : null;
    };

    const normalizeBarcode = (value) => {
      if (!value) return "";

      return String(value)
        .trim()
        .replace(/\.pdf$/i, "")
        .trim();
    };

    const normalizeId = (value) => (value ? value.toString() : null);

    const safeFileName = (value) =>
      String(value || "booklet").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");

    const getImageFiles = (folder) => {
      if (!folder || !fs.existsSync(folder)) return [];

      return fs
        .readdirSync(folder)
        .filter((file) => /\.(png|jpe?g)$/i.test(file))
        .sort((a, b) => {
          const n1 = Number(a.match(/\d+/)?.[0] || 0);
          const n2 = Number(b.match(/\d+/)?.[0] || 0);
          return n1 - n2;
        });
    };

    /* ============================================================
       2. GET SUBJECT AND SCHEMA
    ============================================================ */

    const subject = await Subject.findOne({
      code: subjectCode,
    }).lean();

    if (!subject) {
      return res.status(404).json({
        message: "Subject not found.",
      });
    }

    const relation = await CourseSchemaRelation.findOne({
      subjectId: subject._id,
    }).lean();

    if (!relation) {
      return res.status(404).json({
        message: "Schema relation not found.",
      });
    }

    const schema = await Schema.findById(relation.schemaId).lean();

    if (!schema) {
      return res.status(404).json({
        message: "Schema not found.",
      });
    }

    const schemaType = schema.schemaType;

    if (schemaType !== "booklet_wise" && schemaType !== "question_wise") {
      return res.status(400).json({
        message: `Unsupported schema type: ${schemaType}`,
      });
    }

    const isQuestionWise = schemaType === "question_wise";

    const annotationFolder = isQuestionWise
      ? "Annotations"
      : "BookletAnnotations";

    console.log("📊 Schema Type:", schemaType);
    console.log("📁 Annotation Folder:", annotationFolder);

    /* ============================================================
       3. GET TASKS AND PDFs
    ============================================================ */

    let tasks = [];
    let documents = [];

    if (isQuestionWise) {
      tasks = await Task.find({
        subjectCode,
      }).lean();

      if (!tasks.length) {
        return res.status(404).json({
          message: "No question-wise tasks found.",
        });
      }

      const taskIds = tasks.map((task) => task._id);

      documents = await AnswerPdf.find({
        taskId: { $in: taskIds },
      }).lean();
    } else {
      tasks = await BookletTask.find({
        subjectCode,
      }).lean();

      if (!tasks.length) {
        return res.status(404).json({
          message: "No booklet tasks found.",
        });
      }

      const taskIds = tasks.map((task) => task._id);

      documents = await BookletAnswerPdf.find({
        bookletTaskId: { $in: taskIds },
        status: "true",
      }).lean();
    }

    if (!documents.length) {
      return res.status(404).json({
        message: "No completed booklets found.",
      });
    }

    console.log("📄 Documents Found:", documents.length);

    const taskMap = {};

    for (const task of tasks) {
      taskMap[task._id.toString()] = task;
    }

    /* ============================================================
       4. GET REASSIGNMENT HISTORY
    ============================================================ */

    const reassignmentRecords = await BookletReassignment.find({
      subjectCode,
    })
      .sort({
        reassignedAt: -1,
        createdAt: -1,
      })
      .lean();

    const reassignmentMap = {};

    for (const record of reassignmentRecords) {
      const names = Array.isArray(record.transferredPdfNames)
        ? record.transferredPdfNames
        : [];

      for (const name of names) {
        const barcode = normalizeBarcode(name);

        if (barcode && !reassignmentMap[barcode]) {
          reassignmentMap[barcode] = record;
        }
      }
    }

    /* ============================================================
       5. GET ALL USERS
    ============================================================ */

    const userIds = new Set();

    for (const task of tasks) {
      if (task.userId) {
        userIds.add(task.userId.toString());
      }

      if (task.evaluatorId) {
        userIds.add(task.evaluatorId.toString());
      }
    }

    for (const record of reassignmentRecords) {
      if (record.fromUserId) {
        userIds.add(record.fromUserId.toString());
      }

      if (record.toUserId) {
        userIds.add(record.toUserId.toString());
      }
    }

    for (const doc of documents) {
      if (doc.evaluatorId) {
        userIds.add(doc.evaluatorId.toString());
      }

      if (doc.reviewerId) {
        userIds.add(doc.reviewerId.toString());
      }
    }

    const users = await User.find({
      _id: { $in: Array.from(userIds) },
    })
      .select("_id name email role")
      .lean();

    const userMap = {};

    for (const user of users) {
      userMap[user._id.toString()] = user;
    }

    /* ============================================================
       6. ICON ASSETS
    ============================================================ */

    const iconNames = [
      "Red_Check.png",
      "Black_Check.png",
      "close.png",
      "blank1.png",
      "blank2.png",
      "blank3.png",
      "check1.png",
      "check2.png",
      "check3.png",
      "circle1.png",
      "circle2.png",
      "circle3.png",
      "cross1.png",
      "cross2.png",
      "cross3.png",
      "line1.png",
      "line2.png",
      "line3.png",
      "not_attempt1.png",
      "not_attempt2.png",
      "not_attempt3.png",
      "question1.png",
      "question2.png",
      "question3.png",
      "slantline1.png",
      "slantline2.png",
      "slantline3.png",
      "rough1.png",
      "rough2.png",
      "rough3.png",
      "eye1.png",
      "eye2.png",
      "eye3.png",
    ];

    const iconBytes = {};

    for (const name of iconNames) {
      const iconPath = resolveExistingPath(name);

      if (fs.existsSync(iconPath)) {
        iconBytes[name] = fs.readFileSync(iconPath);
      }
    }

    const iconMap = new Map();

    const getIcon = async (pdfDoc, iconUrl) => {
      if (!iconUrl) return null;

      const url = String(iconUrl).toLowerCase();
      let matchedName = null;

      for (const name of iconNames) {
        const key = name.replace(/\.png$/i, "").toLowerCase();

        if (url.includes(key)) {
          matchedName = name;
          break;
        }
      }

      if (!matchedName || !iconBytes[matchedName]) {
        return null;
      }

      if (!iconMap.has(matchedName)) {
        const image = await pdfDoc.embedPng(iconBytes[matchedName]);

        iconMap.set(matchedName, image);
      }

      return iconMap.get(matchedName);
    };

    /* ============================================================
       7. ANNOTATION DIRECTORY HELPERS
    ============================================================ */

    const getAnnotationDirectories = ({
      document,
      task,
      reassignment,
      userIdsToCheck = [],
    }) => {
      const directories = new Set();
      const docId = document._id.toString();

      if (!isQuestionWise) {
        for (const userId of userIdsToCheck) {
          if (!userId) continue;

          directories.add(path.join(annotationFolder, String(userId), docId));
        }

        return Array.from(directories);
      }

      const possibleUsers = new Set(userIdsToCheck);

      if (task?.userId) {
        possibleUsers.add(task.userId.toString());
      }

      if (task?.evaluatorId) {
        possibleUsers.add(task.evaluatorId.toString());
      }

      if (document.evaluatorId) {
        possibleUsers.add(document.evaluatorId.toString());
      }

      if (document.reviewerId) {
        possibleUsers.add(document.reviewerId.toString());
      }

      if (reassignment?.fromUserId) {
        possibleUsers.add(reassignment.fromUserId.toString());
      }

      if (reassignment?.toUserId) {
        possibleUsers.add(reassignment.toUserId.toString());
      }

      for (const userId of possibleUsers) {
        if (!userId) continue;

        directories.add(path.join(annotationFolder, String(userId), docId));

        if (task?.userId) {
          directories.add(
            path.join(
              annotationFolder,
              String(userId),
              docId,
              String(task.userId),
            ),
          );
        }
      }

      if (task?.evaluatorId && task?.userId) {
        directories.add(
          path.join(
            annotationFolder,
            String(task.evaluatorId),
            docId,
            String(task.userId),
          ),
        );
      }

      return Array.from(directories);
    };

    /* ============================================================
       8. READ ALL ANNOTATION DATA
    ============================================================ */

    const readAnnotationDirectories = (directories) => {
      const annotationMap = {};
      const sourceFiles = new Map();
      const marksData = [];

      for (const relativeDir of directories) {
        const directory = resolveExistingPath(relativeDir);

        if (!fs.existsSync(directory)) continue;

        let files = [];

        try {
          files = fs.readdirSync(directory);
        } catch (error) {
          console.error(
            "Cannot read annotation directory:",
            directory,
            error.message,
          );
          continue;
        }

        for (const file of files) {
          const fullPath = path.join(directory, file);

          if (!fs.statSync(fullPath).isFile()) continue;

          try {
            const raw = fs.readFileSync(fullPath, "utf8");
            const json = JSON.parse(raw);

            const relativeName = path.relative(process.cwd(), fullPath);

            sourceFiles.set(relativeName, raw);

            if (file === "marks.json" || file === "marksData.json") {
              marksData.push(json);
            }

            const pageMatch = file.match(/^page_(\d+)\.json$/i);

            if (pageMatch) {
              const pageNumber = Number(pageMatch[1]);

              if (!annotationMap[pageNumber]) {
                annotationMap[pageNumber] = [];
              }

              const annotations = Array.isArray(json.annotations)
                ? json.annotations
                : [];

              for (const annotation of annotations) {
                annotationMap[pageNumber].push({
                  ...annotation,
                  sourceDirectory: relativeDir,
                });
              }
            }
          } catch (error) {
            console.error("Invalid annotation JSON:", fullPath, error.message);
          }
        }
      }

      return {
        annotationMap,
        sourceFiles,
        marksData,
      };
    };

    /* ============================================================
       9. GET MARKS FROM ANNOTATIONS
    ============================================================ */

    const getMarkSummary = (annotationData) => {
      const result = [];

      for (const data of annotationData.marksData) {
        const marks = Array.isArray(data?.marks) ? data.marks : [];

        for (const mark of marks) {
          result.push({
            question: mark.question ?? mark.questionsName ?? "",
            allottedMarks: Number(mark.allottedMarks ?? mark.mark ?? 0),
            maxMarks: Number(mark.maxMarks ?? 0),
            isSubQuestion: Boolean(mark.isSubQuestion),
          });
        }
      }

      return result;
    };

    /* ============================================================
       10. DRAW QUESTION-WISE ANNOTATIONS
    ============================================================ */

    const drawAnnotations = async ({
      pdfDoc,
      page,
      annotations,
      pageNumber,
      emailBySource = {},
    }) => {
      const pageHeight = page.getHeight();

      for (const annotation of annotations || []) {
        const a = annotation;

        const x = Number(a.x) || 0;
        const y = Number(a.y) || 0;
        const width = Number(a.width) || 0;
        const height = Number(a.height) || 0;

        const email =
          a.email || a.evaluatorEmail || emailBySource[a.sourceDirectory] || "";

        const timestamp = String(a.timeStamps || "");

        const icon = await getIcon(pdfDoc, a.iconUrl);

        if (icon) {
          page.drawImage(icon, {
            x,
            y: pageHeight - y - height,
            width: width || 35,
            height: height || 35,
          });

          if (timestamp) {
            page.drawText(timestamp, {
              x: x + width + 5,
              y: pageHeight - y - 15,
              size: 8,
              color: rgb(0, 0, 0),
            });
          }

          continue;
        }

        const question = String(a.question || "");
        const mark = String(a.mark ?? "");

        const centerX = x + 55;
        const centerY = pageHeight - y - 79;

        page.drawText(`Q${question}`, {
          x: x + 5,
          y: centerY + 25,
          size: 12,
          color: rgb(0, 0, 0),
        });

        page.drawCircle({
          x: centerX,
          y: centerY,
          size: 10,
          borderColor: rgb(0, 0.6, 0),
          borderWidth: 2,
        });

        if (mark !== "") {
          page.drawText(mark, {
            x: centerX - 5,
            y: centerY - 5,
            size: 10,
            color: rgb(0, 0, 0),
          });
        }

        if (timestamp) {
          page.drawText(timestamp, {
            x: centerX + 20,
            y: centerY - 5,
            size: 7,
            color: rgb(0, 0, 0),
          });
        }

        if (email) {
          page.drawText(email, {
            x: x + 5,
            y: centerY - 22,
            size: 7,
            color: rgb(0, 0, 0),
          });
        }
      }
    };

    /* ============================================================
       11. GROUP DOCUMENTS BY BARCODE
    ============================================================ */

    const grouped = new Map();

    for (const document of documents) {
      if (!isQuestionWise && String(document.status) !== "true") {
        continue;
      }

      const barcode = normalizeBarcode(document.answerPdfName);

      if (!barcode) continue;

      if (!grouped.has(barcode)) {
        grouped.set(barcode, {
          barcode,
          answerPdfName: document.answerPdfName,
          documents: [],
        });
      }

      grouped.get(barcode).documents.push(document);
    }

    const groupedBooklets = Array.from(grouped.values());

    console.log("📚 Unique Booklets:", groupedBooklets.length);

    if (!groupedBooklets.length) {
      return res.status(404).json({
        message: "No eligible booklets found.",
      });
    }

    /* ============================================================
       12. BOOKLET-WISE EXPORT
       Original PDF + evaluator/reviewer annotations and marks.
       Question-wise flow continues below.
    ============================================================ */

    if (!isQuestionWise) {
      const getBookletSourcePdf = (booklet) => {
        const originalName =
          booklet.answerPdfName ||
          booklet.documents[0]?.answerPdfName ||
          `${booklet.barcode}.pdf`;

        const candidates = [
          path.join(
            "processedFolder",
            subjectCode,
            "extractedBooklets",
            originalName,
          ),
          path.join(
            "processedFolder",
            subjectCode,
            "extractedBooklets",
            `${booklet.barcode}.pdf`,
          ),
          path.join(
            "processedFolder",
            subjectCode,
            "bookletWiseExtracted",
            `${booklet.barcode}.pdf`,
          ),
        ];

        for (const candidate of candidates) {
          const resolved = resolveExistingPath(candidate);

          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            return resolved;
          }
        }

        return null;
      };

      const getSourceUserId = (relativeDirectory) => {
        const parts = relativeDirectory.split(/[\\/]+/).filter(Boolean);

        const folderIndex = parts.lastIndexOf(annotationFolder);

        return folderIndex >= 0
          ? parts[folderIndex + 1]
          : parts.length >= 2
            ? parts[parts.length - 2]
            : null;
      };

      const cleanPdfText = (value, maxLength = 160) =>
        String(value ?? "")
          .replace(/[^\x20-\x7E]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, maxLength);

      const pageDetailLayouts = new WeakMap();

      const drawAlignedDetails = async ({
        pdfDoc,
        page,
        centerX,
        belowY,
        pageWidth,
        pageHeight,
        lines,
      }) => {
        const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        const fontSize = 14.4;
        const lineHeight = 20;
        const padding = 8;

        const boxWidth = Math.min(440, pageWidth - 60);

        const wrapText = (text, maxWidth) => {
          const words = String(text).split(/\s+/);
          const result = [];
          let current = "";

          for (const word of words) {
            const test = current ? `${current} ${word}` : word;

            if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
              current = test;
            } else {
              if (current) result.push(current);
              current = word;
            }
          }

          if (current) result.push(current);

          return result;
        };

        const wrappedLines = [];

        for (const line of lines.filter(Boolean)) {
          wrappedLines.push(...wrapText(line, boxWidth - padding * 2));
        }

        if (!wrappedLines.length) return;

        const boxHeight = wrappedLines.length * lineHeight + padding * 2;

        let occupied = pageDetailLayouts.get(page);

        if (!occupied) {
          occupied = [];
          pageDetailLayouts.set(page, occupied);
        }

        let boxX = Math.max(
          30,
          Math.min(centerX - boxWidth / 2, pageWidth - boxWidth - 30),
        );

        let boxY = belowY - boxHeight;

        const overlaps = (x, y) => {
          return occupied.some((rect) => {
            const horizontalOverlap =
              x < rect.x + rect.width + 12 && x + boxWidth + 12 > rect.x;

            const verticalOverlap =
              y < rect.y + rect.height + 8 && y + boxHeight + 8 > rect.y;

            return horizontalOverlap && verticalOverlap;
          });
        };

        // First try below the mark, then move down to find
        // an available position without overlapping another entry.
        let foundPosition = false;

        for (let attempt = 0; attempt < 50; attempt++) {
          const candidateY = boxY - attempt * (boxHeight + 12);

          if (candidateY < 25) break;

          if (!overlaps(boxX, candidateY)) {
            boxY = candidateY;
            foundPosition = true;
            break;
          }
        }

        // If there is no room below, try above the mark.
        if (!foundPosition) {
          for (let attempt = 0; attempt < 50; attempt++) {
            const candidateY = belowY + 25 + attempt * (boxHeight + 12);

            if (candidateY + boxHeight > pageHeight - 25) {
              break;
            }

            if (!overlaps(boxX, candidateY)) {
              boxY = candidateY;
              foundPosition = true;
              break;
            }
          }
        }

        if (!foundPosition) {
          console.warn("No free space for annotation details on this page.");
          return;
        }

        occupied.push({
          x: boxX,
          y: boxY,
          width: boxWidth,
          height: boxHeight,
        });

        // TEXT ONLY — NO WHITE BACKGROUND.
        let textY = boxY + boxHeight - padding - fontSize;

        for (const line of wrappedLines) {
          const textWidth = font.widthOfTextAtSize(line, fontSize);

          page.drawText(line, {
            x: boxX + (boxWidth - textWidth) / 2,
            y: textY,
            size: fontSize,
            font,
            color: rgb(0, 0, 0),
          });

          textY -= lineHeight;
        }
      };

      /* ============================================
   VALIDATE BOOKLET MARKS
============================================ */

      const hasValidMark = (value) => {
        if (
          value === undefined ||
          value === null ||
          String(value).trim() === ""
        ) {
          return false;
        }

        const numericValue = Number(value);

        // Ignore default/unfilled zero marks.
        return Number.isFinite(numericValue) && numericValue !== 0;
      };

      if (!isQuestionWise) {
        // Other booklet-wise helper functions...

        const drawAlignedDetails = async (
          {
            // Existing code
          },
        ) => {
          // Existing code
        };

        // ADD hasValidMark HERE
        const hasValidMark = (value) => {
          if (
            value === undefined ||
            value === null ||
            String(value).trim() === ""
          ) {
            return false;
          }

          const numericValue = Number(value);
          return Number.isFinite(numericValue) && numericValue !== 0;
        };

        // Existing annotation function
        const drawBookletAnnotation = async (
          {
            // Existing code
          },
        ) => {
          // Existing code
        };
      }

      const drawBookletAnnotation = async ({
        pdfDoc,
        page,
        annotation,
        imageWidth,
        imageHeight,
        sourceUser,
        suppressMark = false,
      }) => {
        const pageWidth = page.getWidth();
        const pageHeight = page.getHeight();

        const scaleX = imageWidth > 0 ? pageWidth / imageWidth : 1;

        const scaleY = imageHeight > 0 ? pageHeight / imageHeight : 1;

        const rawX = Number(annotation.x) || 0;
        const rawY = Number(annotation.y) || 0;
        const rawWidth = Number(annotation.width) || 35;
        const rawHeight = Number(annotation.height) || 35;

        const x = rawX * scaleX;
        const y = pageHeight - (rawY + rawHeight) * scaleY;

        const width = Math.max(20, rawWidth * scaleX);
        const height = Math.max(20, rawHeight * scaleY);

        const questionNumber = String(
          annotation.question ||
            annotation.questionsName ||
            annotation.markData?.questionsName ||
            "",
        );

        const markDataValue =
          annotation.markData?.allottedMarks ?? annotation.markData?.mark;

        let annotationMark = "";

        if (hasValidMark(annotation.mark)) {
          annotationMark = annotation.mark;
        } else if (hasValidMark(markDataValue)) {
          annotationMark = markDataValue;
        }

        const markValue = annotationMark !== "" ? String(annotationMark) : "";

        const icon = await getIcon(pdfDoc, annotation.iconUrl);

        const radius = 25;

        // ORIGINAL ANNOTATION ICON
        if (icon) {
          page.drawImage(icon, {
            x,
            y: pageHeight - (rawY + rawHeight) * scaleY,
            width,
            height,
          });
        }

        // POSITION THE NUMERICAL MARK BESIDE THE ANNOTATION.
        let centerX = x + width / 2;
        let centerY = y + height / 2;

        if (icon && markValue !== "") {
          centerX = x + width + radius + 15;

          if (centerX + radius > pageWidth - 25) {
            centerX = x - radius - 15;
          }
        }

        centerX = Math.max(
          radius + 25,
          Math.min(centerX, pageWidth - radius - 25),
        );

        centerY = Math.max(
          radius + 45,
          Math.min(centerY, pageHeight - radius - 35),
        );

        // DRAW CIRCULAR MARK.
        if (markValue !== "") {
          page.drawCircle({
            x: centerX,
            y: centerY,
            size: radius,
            borderColor: rgb(0, 0.55, 0),
            borderWidth: 3,
            borderOpacity: 1,
          });

          const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

          const markFontSize = 22.4;

          const markWidth = boldFont.widthOfTextAtSize(markValue, markFontSize);

          page.drawText(markValue, {
            x: centerX - markWidth / 2,
            y: centerY - markFontSize / 3,
            size: markFontSize,
            font: boldFont,
            color: rgb(0, 0, 0),
          });
        }

        // QUESTION NUMBER
        if (questionNumber) {
          const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

          const questionText = `Q${questionNumber}`;
          const questionFontSize = 16;

          const questionWidth = boldFont.widthOfTextAtSize(
            questionText,
            questionFontSize,
          );

          page.drawText(questionText, {
            x: centerX - questionWidth / 2,
            y: centerY + radius + 7,
            size: questionFontSize,
            font: boldFont,
            color: rgb(0, 0, 0),
          });
        }

        // EVALUATOR / REVIEWER DETAILS — DRAW ONLY ONCE.
        const role = String(annotation.role || sourceUser?.role || "User");

        const email = String(
          annotation.email ||
            annotation.evaluatorEmail ||
            annotation.markData?.email ||
            sourceUser?.email ||
            "",
        );

        const timestamp = String(
          annotation.timeStamps ||
            annotation.markTimestamp ||
            annotation.markData?.markTimestamp ||
            annotation.timestamp ||
            "",
        );

        await drawAlignedDetails({
          pdfDoc,
          page,
          centerX,
          belowY: centerY - radius - 5,
          pageWidth,
          pageHeight,
          lines: [role, email, timestamp],
        });
      };

      const drawBookletMark = async ({
        pdfDoc,
        page,
        mark,
        sourceUser,
        index,
      }) => {
        const pageWidth = page.getWidth();
        const pageHeight = page.getHeight();

        const questionNumber = String(
          mark.question || mark.questionsName || "",
        );

        const rawMarkValue = mark.allottedMarks ?? mark.mark;

        if (!hasValidMark(rawMarkValue)) {
          return;
        }

        const markValue = String(rawMarkValue);

        const role = String(mark.role || sourceUser?.role || "User");

        const email = String(mark.email || sourceUser?.email || "");

        const timestamp = String(mark.timeStamps || mark.updatedAt || "");

        const radius = 25;

        // Place badges inside the page, not against its border.
        // Stack them vertically with adequate spacing.
        const centerX = Math.min(220, pageWidth / 2);

        const centerY = pageHeight - 85 - index * 125;

        if (centerY - radius < 35) {
          console.warn("Not enough room for mark:", questionNumber, "on page.");
          return;
        }

        // QUESTION NUMBER ABOVE THE CIRCLE.
        if (questionNumber) {
          const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

          const questionText = `Q${questionNumber}`;
          const questionFontSize = 16;

          const questionWidth = font.widthOfTextAtSize(
            questionText,
            questionFontSize,
          );

          page.drawText(questionText, {
            x: centerX - questionWidth / 2,
            y: centerY + radius + 8,
            size: questionFontSize,
            font,
            color: rgb(0, 0, 0),
          });
        }

        // CIRCULAR MARK.
        page.drawCircle({
          x: centerX,
          y: centerY,
          size: radius,
          borderColor: rgb(0, 0.55, 0),
          borderWidth: 3,
          color: rgb(1, 1, 1),
          opacity: 0,
          borderOpacity: 1,
        });

        // LARGE MARK VALUE.
        if (markValue !== "") {
          const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

          const fontSize = 22.4;

          const markWidth = font.widthOfTextAtSize(markValue, fontSize);

          page.drawText(markValue, {
            x: centerX - markWidth / 2,
            y: centerY - fontSize / 3,
            size: fontSize,
            font,
            color: rgb(0, 0, 0),
          });
        }

        // DETAILS DIRECTLY BELOW THE MARK.
        await drawAlignedDetails({
          pdfDoc,
          page,
          centerX,
          belowY: centerY - radius - 5,
          pageWidth,
          pageHeight,
          lines: [role, email, timestamp],
        });
      };

      const processOriginalBooklet = async (booklet) => {
        // BOOKLET-WISE IMAGES ARE STORED HERE:
        // processedFolder/<subjectCode>/bookletWiseExtracted/<barcode>/

        const imageFolder = resolveImageFolder(
          path.join("bookletWiseExtracted", booklet.barcode),
        );

        if (!imageFolder) {
          throw new Error(
            `Booklet image folder not found: processedFolder/${subjectCode}/bookletWiseExtracted/${booklet.barcode}`,
          );
        }

        const imageFiles = getImageFiles(imageFolder);

        if (!imageFiles.length) {
          throw new Error(`No page images found inside: ${imageFolder}`);
        }

        console.log("========================================");
        console.log("BOOKLET:", booklet.barcode);
        console.log("IMAGE FOLDER:", imageFolder);
        console.log("TOTAL IMAGES:", imageFiles.length);
        console.log("========================================");

        // Create PDF using the extracted booklet page images.
        const pdfDoc = await PDFDocument.create();

        const pages = {};

        for (const imageName of imageFiles) {
          const match = imageName.match(/(\d+)/);

          if (!match) continue;

          const pageNumber = Number(match[1]);

          if (!pageNumber || pages[pageNumber]) continue;

          const imagePath = path.join(imageFolder, imageName);
          const imageBytes = fs.readFileSync(imagePath);

          let image;

          if (/\.jpe?g$/i.test(imageName)) {
            image = await pdfDoc.embedJpg(imageBytes);
          } else {
            image = await pdfDoc.embedPng(imageBytes);
          }

          const page = pdfDoc.addPage([image.width, image.height]);

          page.drawImage(image, {
            x: 0,
            y: 0,
            width: image.width,
            height: image.height,
          });

          pages[pageNumber] = {
            page,
            width: image.width,
            height: image.height,
          };
        }

        const pageNumbers = Object.keys(pages)
          .map(Number)
          .sort((a, b) => a - b);

        if (!pageNumbers.length) {
          throw new Error(
            `No valid booklet pages could be generated: ${imageFolder}`,
          );
        }

        // Collect evaluator and reviewer user IDs.
        const reassignment = reassignmentMap[booklet.barcode];

        const candidateUserIds = new Set();

        for (const document of booklet.documents) {
          const task = taskMap[document.bookletTaskId?.toString()];

          if (task?.userId) {
            candidateUserIds.add(task.userId.toString());
          }

          if (task?.evaluatorId) {
            candidateUserIds.add(task.evaluatorId.toString());
          }

          if (document.evaluatorId) {
            candidateUserIds.add(document.evaluatorId.toString());
          }

          if (document.reviewerId) {
            candidateUserIds.add(document.reviewerId.toString());
          }
        }

        if (reassignment?.fromUserId) {
          candidateUserIds.add(reassignment.fromUserId.toString());
        }

        if (reassignment?.toUserId) {
          candidateUserIds.add(reassignment.toUserId.toString());
        }

        const annotationEntriesByPage = new Map();
        const markEntriesByPage = new Map();

        // Marks from marksData.json, indexed by booklet + user + question.
        const markDataByUserQuestion = new Map();

        const seenAnnotations = new Set();
        const seenMarks = new Set();

        // Summary-page data: keep evaluator and reviewer marks separate.
        const summaryRows = [];
        const summaryKeys = new Set();
        const summaryMarksByUser = {};
        const summaryQuestionMaxMarks = {};
        const summaryTotalsByRole = { evaluator: 0, reviewer: 0 };

        const normalizeQuestionKey = (value) =>
          String(value ?? "")
            .trim()
            .replace(/^Q/i, "")
            .replace(/\\s+/g, "")
            .toUpperCase();

        const getSummaryRole = (roleValue) => {
          const role = String(roleValue || "").toLowerCase();
          return role.includes("review") || role.includes("deputy")
            ? "reviewer"
            : "evaluator";
        };

        const compareQuestionNumbers = (a, b) => {
          const parse = (value) =>
            String(value ?? "")
              .replace(/^Q/i, "")
              .split(".")
              .map((part) => {
                const number = Number(part);
                return Number.isFinite(number) ? number : part.toLowerCase();
              });

          const left = parse(a);
          const right = parse(b);
          const length = Math.max(left.length, right.length);

          for (let i = 0; i < length; i++) {
            if (left[i] === undefined) return -1;
            if (right[i] === undefined) return 1;
            if (left[i] === right[i]) continue;

            if (typeof left[i] === "number" && typeof right[i] === "number") {
              return left[i] - right[i];
            }

            return String(left[i]).localeCompare(String(right[i]));
          }
          return 0;
        };

        const hasValidMark = (value) => {
          if (
            value === undefined ||
            value === null ||
            String(value).trim() === ""
          ) {
            return false;
          }

          const numericValue = Number(value);
          // Zero is treated as an unfilled/default mark.
          return Number.isFinite(numericValue) && numericValue !== 0;
        };

        const getMarkDataKey = (documentId, userId, question) =>
          `${documentId}|${userId || ""}|${normalizeQuestionKey(question)}`;

        const getSourceUserId = (relativeDirectory) => {
          const parts = relativeDirectory.split(/[\\/]+/).filter(Boolean);
          const folderIndex = parts.lastIndexOf("BookletAnnotations");
          return folderIndex >= 0 ? parts[folderIndex + 1] : null;
        };

        const addBookletSummaryRow = ({
          mark,
          sourceUser,
          documentId,
          pageNumber,
          markData,
        }) => {
          const question = String(
            mark?.question || mark?.questionsName ||
            markData?.questionsName || markData?.question || ""
          );
          const rawValue =
            mark?.allottedMarks ?? mark?.mark ??
            markData?.allottedMarks ?? markData?.mark;

          if (!question || !hasValidMark(rawValue)) return;

          const userId = String(
            mark?._sourceUserId || markData?._sourceUserId ||
            sourceUser?._id || ""
          );
          const normalizedQuestion = normalizeQuestionKey(question);
          const uniqueKey = `${documentId || ""}|${userId}|${normalizedQuestion}`;
          if (summaryKeys.has(uniqueKey)) return;
          summaryKeys.add(uniqueKey);

          const email = String(
            mark?.email || markData?.email || sourceUser?.email || ""
          );
          const role = String(
            mark?.role || markData?.role || sourceUser?.role || "User"
          );
          const roleGroup = getSummaryRole(role);
          const value = Number(rawValue);
          const maxMarks = Number(markData?.maxMarks ?? mark?.maxMarks ?? 0);

          summaryRows.push({
            question: `Q${question.replace(/^Q/i, "")}`,
            questionSortKey: question,
            marks: value,
            maxMarks,
            page: Number(pageNumber || mark?.page || ""),
            role,
            roleGroup,
            email,
            evaluatorReviewer: [role, email].filter(Boolean).join(" / "),
            time: String(
              mark?.timeStamps || mark?.markTimestamp ||
              markData?.timerStamps || markData?.updatedAt ||
              mark?.updatedAt || ""
            ),
          });

          summaryTotalsByRole[roleGroup] += value;
          const userKey = `${roleGroup} - ${email || role || userId || "Unknown user"}`;
          summaryMarksByUser[userKey] =
            (summaryMarksByUser[userKey] || 0) + value;

          if (maxMarks > 0) {
            summaryQuestionMaxMarks[normalizedQuestion] = maxMarks;
          }
        };

        // Read annotations and marks for every evaluator/reviewer.
        for (const document of booklet.documents) {
          const task = taskMap[document.bookletTaskId?.toString()];

          const directories = getAnnotationDirectories({
            document,
            task,
            reassignment,
            userIdsToCheck: Array.from(candidateUserIds),
          });

          for (const relativeDirectory of directories) {
            const directory = resolveExistingPath(relativeDirectory);

            if (!fs.existsSync(directory)) continue;

            const sourceUserId = getSourceUserId(relativeDirectory);

            const sourceUser = userMap[sourceUserId] || null;

            let files = [];

            try {
              files = fs.readdirSync(directory);
            } catch (error) {
              console.error(
                "Cannot read annotation directory:",
                directory,
                error.message,
              );
              continue;
            }

            for (const fileName of files) {
              const fullPath = path.join(directory, fileName);

              if (!fs.statSync(fullPath).isFile()) continue;

              let json;

              try {
                json = JSON.parse(fs.readFileSync(fullPath, "utf8"));
              } catch (error) {
                console.warn(
                  "Invalid annotation JSON:",
                  fullPath,
                  error.message,
                );
                continue;
              }

              // BOOKLET-WISE QUESTION MARKS
              // Actual marks are stored in marksData.json, not only marks.json.
              if (/^marksData\.json$/i.test(fileName)) {
                const marks = Array.isArray(json.marks) ? json.marks : [];

                for (const mark of marks) {
                  const question = mark.questionsName || mark.question;

                  if (!question) continue;

                  const key = getMarkDataKey(
                    document._id.toString(),
                    sourceUserId,
                    question,
                  );

                  const markValue = mark.allottedMarks ?? mark.mark;

                  if (!hasValidMark(markValue)) {
                    continue;
                  }

                  markDataByUserQuestion.set(key, {
                    ...mark,
                    question: String(question),
                    allottedMarks: markValue,
                    role: sourceUser?.role || "user",
                    email: sourceUser?.email || "",
                    _sourceUserId: sourceUserId,
                    _documentId: document._id.toString(),
                    markTimestamp: mark.timerStamps || mark.updatedAt || "",
                  });
                }

                console.log(`📊 Marks loaded from ${fullPath}:`, marks.length);
              }

              // PAGE ANNOTATIONS
              const pageMatch = fileName.match(/^page_(\d+)\.json$/i);

              if (pageMatch) {
                const pageNumber = Number(pageMatch[1]);

                if (!annotationEntriesByPage.has(pageNumber)) {
                  annotationEntriesByPage.set(pageNumber, []);
                }

                const annotations = Array.isArray(json.annotations)
                  ? json.annotations
                  : [];

                for (const annotation of annotations) {
                  const enriched = {
                    ...annotation,
                    role: annotation.role || sourceUser?.role || "user",
                    email:
                      annotation.email ||
                      annotation.evaluatorEmail ||
                      sourceUser?.email ||
                      "",
                    _sourceUserId: sourceUserId,
                    _documentId: document._id.toString(),
                  };

                  // Deduplicate repeated copies of the same annotation.
                  // Keep evaluator and reviewer entries separate using sourceUserId.
                  const uniqueKey = [
                    document._id.toString(),
                    sourceUserId || "",
                    pageNumber,
                    normalizeQuestionKey(
                      enriched.question || enriched.questionsName,
                    ),
                    Number(enriched.x || 0).toFixed(2),
                    Number(enriched.y || 0).toFixed(2),
                    String(enriched.iconUrl || "")
                      .trim()
                      .toLowerCase(),
                    String(enriched.mark ?? ""),
                  ].join("|");

                  if (seenAnnotations.has(uniqueKey)) {
                    console.log("Duplicate annotation skipped:", uniqueKey);
                    continue;
                  }

                  seenAnnotations.add(uniqueKey);

                  annotationEntriesByPage.get(pageNumber).push({
                    annotation: enriched,
                    sourceUser,
                  });
                }
              }

              // MARKS
              if (/^marks\.json$/i.test(fileName)) {
                const marks = Array.isArray(json.marks) ? json.marks : [];

                for (const mark of marks) {
                  const pageNumber = Number(mark.page);

                  if (!Number.isInteger(pageNumber) || pageNumber < 1) {
                    continue;
                  }

                  if (!markEntriesByPage.has(pageNumber)) {
                    markEntriesByPage.set(pageNumber, []);
                  }

                  const markValue = mark.allottedMarks ?? mark.mark;

                  // Ignore empty/default zero marks.
                  if (!hasValidMark(markValue)) {
                    continue;
                  }

                  const enrichedMark = {
                    ...mark,
                    role: mark.role || sourceUser?.role || "user",
                    email: mark.email || sourceUser?.email || "",
                    _sourceUserId: sourceUserId,
                    _documentId: document._id.toString(),
                  };

                  // Only one final mark per user, document, page and question.
                  const uniqueKey = [
                    document._id.toString(),
                    sourceUserId || "",
                    pageNumber,
                    normalizeQuestionKey(
                      enrichedMark.question || enrichedMark.questionsName,
                    ),
                  ].join("|");

                  if (seenMarks.has(uniqueKey)) {
                    console.log("Duplicate mark skipped:", uniqueKey);
                    continue;
                  }

                  seenMarks.add(uniqueKey);

                  markEntriesByPage.get(pageNumber).push({
                    mark: enrichedMark,
                    sourceUser,
                  });
                }
              }

              // marksData.json contains question-level marks data.
              // It is not used to duplicate marks.json events.
            }
          }
        }

        // DRAW ANNOTATIONS ON THEIR ORIGINAL PAGE.
        for (const [pageNumber, entries] of annotationEntriesByPage) {
          const pageInfo = pages[pageNumber];

          if (!pageInfo) {
            console.warn("Annotation page does not exist:", pageNumber);
            continue;
          }

          for (const entry of entries) {
            const originalAnnotation = entry.annotation;

            const questionKey = getMarkDataKey(
              originalAnnotation._documentId ||
                booklet.documents
                  .find(
                    (doc) =>
                      doc._id.toString() ===
                      String(originalAnnotation._documentId || ""),
                  )
                  ?._id?.toString() ||
                booklet.documents[0]?._id?.toString(),
              originalAnnotation._sourceUserId,
              originalAnnotation.question || originalAnnotation.questionsName,
            );

            const markData = markDataByUserQuestion.get(questionKey);

            const annotation = {
              ...originalAnnotation,

              // Prefer the page annotation's own mark.
              // Otherwise use allottedMarks from marksData.json.
              mark:
                originalAnnotation.mark !== undefined &&
                originalAnnotation.mark !== null &&
                originalAnnotation.mark !== ""
                  ? originalAnnotation.mark
                  : markData?.allottedMarks,

              question:
                originalAnnotation.question ||
                originalAnnotation.questionsName ||
                markData?.questionsName ||
                "",

              markData,

              markTimestamp:
                originalAnnotation.timeStamps ||
                markData?.timerStamps ||
                markData?.updatedAt ||
                "",
            };

            addBookletSummaryRow({
              mark: {
                ...annotation,
                _sourceUserId: originalAnnotation._sourceUserId,
              },
              sourceUser: entry.sourceUser,
              documentId: originalAnnotation._documentId,
              pageNumber,
              markData,
            });

            const matchingMark = (markEntriesByPage.get(pageNumber) || []).some(
              ({ mark }) =>
                String(mark._sourceUserId || "") ===
                  String(annotation._sourceUserId || "") &&
                normalizeQuestionKey(mark.question || mark.questionsName) ===
                  normalizeQuestionKey(annotation.question) &&
                String(mark.allottedMarks ?? mark.mark ?? "") ===
                  String(annotation.mark ?? ""),
            );

            await drawBookletAnnotation({
              pdfDoc,
              page: pageInfo.page,
              annotation,
              imageWidth: pageInfo.width,
              imageHeight: pageInfo.height,
              sourceUser: entry.sourceUser,
              suppressMark: matchingMark && !markData,
            });
          }
        }

        // DRAW MARK EVENTS ON THEIR CORRESPONDING PAGE.

        for (const [pageNumber, entries] of markEntriesByPage) {
          const pageInfo = pages[pageNumber];

          if (!pageInfo) {
            console.warn("Marks page does not exist:", pageNumber);
            continue;
          }

          const pageAnnotations = annotationEntriesByPage.get(pageNumber) || [];

          const uniqueMarks = entries.filter(({ mark }) => {
            const markUserId = String(mark._sourceUserId || "");

            const markDocumentId = String(mark._documentId || "");

            const markQuestion = normalizeQuestionKey(
              mark.question || mark.questionsName,
            );

            const markValue = mark.allottedMarks ?? mark.mark;

            // Never draw an empty or default zero mark.
            if (!hasValidMark(markValue)) {
              return false;
            }

            // Check whether this mark is already represented
            // by the annotation drawn on this page.
            const alreadyDrawn = pageAnnotations.some(({ annotation }) => {
              const annotationUserId = String(annotation._sourceUserId || "");

              const annotationDocumentId = String(annotation._documentId || "");

              const annotationQuestion = normalizeQuestionKey(
                annotation.question || annotation.questionsName,
              );

              if (
                markUserId !== annotationUserId ||
                markDocumentId !== annotationDocumentId ||
                markQuestion !== annotationQuestion
              ) {
                return false;
              }

              const annotationMarkData = markDataByUserQuestion.get(
                getMarkDataKey(
                  annotationDocumentId,
                  annotationUserId,
                  annotationQuestion,
                ),
              );

              const annotationMark = hasValidMark(annotation.mark)
                ? annotation.mark
                : (annotationMarkData?.allottedMarks ??
                  annotationMarkData?.mark);

              return hasValidMark(annotationMark);
            });

            return !alreadyDrawn;
          });

          console.log(
            `Page ${pageNumber}: ${entries.length} mark events, ${uniqueMarks.length} additional marks to draw.`,
          );

          for (const [index, entry] of uniqueMarks.entries()) {
            await drawBookletMark({
              pdfDoc,
              page: pageInfo.page,
              mark: entry.mark,
              sourceUser: entry.sourceUser,
              index,
            });

            const standaloneMark = entry.mark;
            const standaloneMarkData = markDataByUserQuestion.get(
              getMarkDataKey(
                standaloneMark._documentId,
                standaloneMark._sourceUserId,
                standaloneMark.question || standaloneMark.questionsName,
              ),
            );

            addBookletSummaryRow({
              mark: standaloneMark,
              sourceUser: entry.sourceUser,
              documentId: standaloneMark._documentId,
              pageNumber,
              markData: standaloneMarkData,
            });
          }
        }

        /* ============================================================
           BOOKLET-WISE SUMMARY PAGE
           One row per question with separate evaluator/reviewer marks.
        ============================================================ */

        const summaryPage = pdfDoc.addPage([1300, 1800]);
        const summaryPageHeight = summaryPage.getHeight();

        summaryPage.drawText(`Booklet Name: ${booklet.answerPdfName || booklet.barcode}`, {
          x: 50,
          y: summaryPageHeight - 50,
          size: 20,
          font: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
        });

        summaryPage.drawText(`Schema: ${schemaType}`, {
          x: 50,
          y: summaryPageHeight - 80,
          size: 12,
          font: await pdfDoc.embedFont(StandardFonts.Helvetica),
        });

        const summaryFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const summaryBoldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        // Natural numeric ordering: Q1.1, Q1.2 ... Q1.5, Q2, Q3, Q4, Q5.
        summaryRows.sort((a, b) =>
          compareQuestionNumbers(a.questionSortKey, b.questionSortKey) ||
          a.roleGroup.localeCompare(b.roleGroup) ||
          String(a.email).localeCompare(String(b.email))
        );

        // Combine evaluator and reviewer entries into one row per question.
        const combinedQuestionRows = new Map();

        for (const row of summaryRows) {
          const questionKey = normalizeQuestionKey(row.question);
          if (!questionKey) continue;

          if (!combinedQuestionRows.has(questionKey)) {
            combinedQuestionRows.set(questionKey, {
              question: `Q${questionKey}`,
              questionSortKey: row.questionSortKey || questionKey,
              evaluatorMarks: 0,
              reviewerMarks: 0,
              evaluatorUsers: new Set(),
              reviewerUsers: new Set(),
            });
          }

          const combined = combinedQuestionRows.get(questionKey);

          if (row.roleGroup === "reviewer") {
            combined.reviewerMarks += Number(row.marks || 0);
            if (row.email) combined.reviewerUsers.add(String(row.email));
            else if (row.role) combined.reviewerUsers.add(String(row.role));
          } else {
            combined.evaluatorMarks += Number(row.marks || 0);
            if (row.email) combined.evaluatorUsers.add(String(row.email));
            else if (row.role) combined.evaluatorUsers.add(String(row.role));
          }
        }

        const orderedCombinedRows = Array.from(combinedQuestionRows.values()).sort(
          (a, b) => compareQuestionNumbers(a.questionSortKey, b.questionSortKey)
        );

        let summaryY = summaryPageHeight - 130;
        const summaryHeaders = [
          ["Question", 50],
          ["Evaluator Marks", 300],
          ["Reviewer Marks", 560],
          ["Evaluator", 820],
          ["Reviewer", 1060],
        ];

        for (const [label, x] of summaryHeaders) {
          summaryPage.drawText(label, {
            x,
            y: summaryY,
            size: 12,
            font: summaryBoldFont,
          });
        }
        summaryY -= 32;

        for (const row of orderedCombinedRows) {
          if (summaryY < 180) break;

          const evaluatorUsers = Array.from(row.evaluatorUsers).join(", ");
          const reviewerUsers = Array.from(row.reviewerUsers).join(", ");

          summaryPage.drawText(String(row.question), {
            x: 50, y: summaryY, size: 10, font: summaryFont,
          });
          summaryPage.drawText(String(row.evaluatorMarks), {
            x: 300, y: summaryY, size: 10, font: summaryFont,
          });
          summaryPage.drawText(String(row.reviewerMarks), {
            x: 560, y: summaryY, size: 10, font: summaryFont,
          });
          summaryPage.drawText(evaluatorUsers.slice(0, 32), {
            x: 820, y: summaryY, size: 9, font: summaryFont,
          });
          summaryPage.drawText(reviewerUsers.slice(0, 32), {
            x: 1060, y: summaryY, size: 9, font: summaryFont,
          });

          summaryY -= 24;
        }

        summaryY -= 20;
        summaryPage.drawText("USER-WISE MARKS", {
          x: 50,
          y: summaryY,
          size: 14,
          font: summaryBoldFont,
        });
        summaryY -= 30;

        for (const [user, marks] of Object.entries(summaryMarksByUser)) {
          if (summaryY < 150) break;
          summaryPage.drawText(`${user}: ${marks}`, {
            x: 50,
            y: summaryY,
            size: 11,
            font: summaryFont,
          });
          summaryY -= 20;
        }

        const summaryMaximumMarks = Object.values(summaryQuestionMaxMarks).reduce(
          (sum, value) => sum + Number(value || 0),
          0,
        );

        summaryY -= 25;
        summaryPage.drawText(`Evaluator Total Marks: ${summaryTotalsByRole.evaluator}`, {
          x: 50,
          y: summaryY,
          size: 14,
          font: summaryBoldFont,
        });
        summaryPage.drawText(`Reviewer Total Marks: ${summaryTotalsByRole.reviewer}`, {
          x: 470,
          y: summaryY,
          size: 14,
          font: summaryBoldFont,
        });

        summaryY -= 28;
        summaryPage.drawText(`Maximum Marks: ${summaryMaximumMarks}`, {
          x: 50,
          y: summaryY,
          size: 14,
          font: summaryBoldFont,
        });

        pdfDoc.setTitle(`${booklet.barcode} - Completed Booklet`);

        pdfDoc.setSubject(
          "Booklet with evaluator and reviewer annotations and marks",
        );

        const pdfBytes = await pdfDoc.save();

        return {
          barcode: booklet.barcode,
          pdfBytes: Buffer.from(pdfBytes),
          pageCount: pageNumbers.length + 1,
          summaryTotalMarks: summaryTotalsByRole.evaluator + summaryTotalsByRole.reviewer,
          summaryTotalsByRole,
          summaryMarksByUser,
          annotationCount: Array.from(annotationEntriesByPage.values()).reduce(
            (sum, list) => sum + list.length,
            0,
          ),
          markCount: Array.from(markEntriesByPage.values()).reduce(
            (sum, list) => sum + list.length,
            0,
          ),
        };
      };

      const limit = pLimit(2);

      const bookletResults = await Promise.all(
        groupedBooklets.map((booklet) =>
          limit(async () => {
            try {
              return await processOriginalBooklet(booklet);
            } catch (error) {
              console.error(
                "Booklet-wise PDF processing failed:",
                booklet.barcode,
                error,
              );

              return {
                barcode: booklet.barcode,
                error: error.message,
              };
            }
          }),
        ),
      );

      const successfulBookletPdfs = bookletResults.filter(
        (item) => item && Buffer.isBuffer(item.pdfBytes),
      );

      const failedBookletPdfs = bookletResults.filter(
        (item) => !item || !Buffer.isBuffer(item.pdfBytes),
      );

      if (!successfulBookletPdfs.length) {
        return res.status(404).json({
          message:
            "No completed booklet PDFs could be generated. Check the original PDF files in processedFolder/<subjectCode>/extractedBooklets/.",
          schemaType,
          totalBooklets: groupedBooklets.length,
          failedBooklets: failedBookletPdfs,
        });
      }

      archive = archiver("zip", {
        zlib: { level: 6 },
      });

      archive.on("warning", (error) => {
        console.warn("ZIP warning:", error.message);
      });

      archive.on("error", (error) => {
        console.error("ZIP error:", error);

        if (!res.headersSent) {
          res.status(500).json({
            message: "Failed to create completed booklet ZIP.",
            error: error.message,
          });
        } else {
          res.destroy(error);
        }
      });

      res.setHeader("Content-Type", "application/zip");

      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeFileName(subjectCode)}_completed_booklets.zip"`,
      );

      archive.pipe(res);

      for (const result of successfulBookletPdfs) {
        archive.append(result.pdfBytes, {
          name: `${safeFileName(result.barcode)}.pdf`,
        });
      }

      await archive.finalize();
      archiveFinalized = true;

      console.log("==================================================");
      console.log("BOOKLET-WISE DOWNLOAD COMPLETED");
      console.log("Generated PDFs:", successfulBookletPdfs.length);
      console.log("Failed PDFs:", failedBookletPdfs.length);
      console.log("==================================================");

      return;
    }

    /* ============================================================
       13. QUESTION-WISE PROCESSING
       Uses the same annotation/mark rendering and de-duplication
       approach as booklet-wise. The booklet-wise branch above is
       intentionally left unchanged.
    ============================================================ */

    const hasValidQuestionMark = (value) => {
      if (value === undefined || value === null || String(value).trim() === "") {
        return false;
      }
      const numericValue = Number(value);
      return Number.isFinite(numericValue) && numericValue !== 0;
    };

    const normalizeQuestionWiseKey = (value) =>
      String(value ?? "")
        .trim()
        .replace(/^Q/i, "")
        .replace(/\s+/g, "")
        .toUpperCase();

    const getQuestionWiseSourceUserId = (relativeDirectory) => {
      const parts = String(relativeDirectory).split(/[\\/]+/).filter(Boolean);
      const folderIndex = parts.lastIndexOf("Annotations");
      return folderIndex >= 0 ? parts[folderIndex + 1] : null;
    };

    const cleanQuestionWiseText = (value, maxLength = 160) =>
      String(value ?? "")
        .replace(/[^\x20-\x7E]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLength);

    const questionWiseDetailLayouts = new WeakMap();

    const drawQuestionWiseDetails = async ({
      pdfDoc,
      page,
      centerX,
      belowY,
      lines,
    }) => {
      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const fontSize = 14.4;
      const lineHeight = 20;
      const padding = 8;
      const pageWidth = page.getWidth();
      const pageHeight = page.getHeight();
      const boxWidth = Math.min(440, pageWidth - 60);

      const wrapText = (value, maxWidth) => {
        const words = String(value).split(/\s+/);
        const output = [];
        let current = "";
        for (const word of words) {
          const candidate = current ? `${current} ${word}` : word;
          if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
            current = candidate;
          } else {
            if (current) output.push(current);
            current = word;
          }
        }
        if (current) output.push(current);
        return output;
      };

      const wrapped = [];
      for (const line of lines.filter(Boolean)) {
        wrapped.push(...wrapText(cleanQuestionWiseText(line), boxWidth - padding * 2));
      }
      if (!wrapped.length) return;

      const boxHeight = wrapped.length * lineHeight + padding * 2;
      let occupied = questionWiseDetailLayouts.get(page);
      if (!occupied) {
        occupied = [];
        questionWiseDetailLayouts.set(page, occupied);
      }

      const boxX = Math.max(30, Math.min(centerX - boxWidth / 2, pageWidth - boxWidth - 30));
      const overlaps = (x, y) =>
        occupied.some((rect) =>
          x < rect.x + rect.width + 12 &&
          x + boxWidth + 12 > rect.x &&
          y < rect.y + rect.height + 8 &&
          y + boxHeight + 8 > rect.y
        );

      let boxY = belowY - boxHeight;
      let placed = false;

      for (let i = 0; i < 50; i++) {
        const candidateY = boxY - i * (boxHeight + 12);
        if (candidateY < 25) break;
        if (!overlaps(boxX, candidateY)) {
          boxY = candidateY;
          placed = true;
          break;
        }
      }

      if (!placed) {
        for (let i = 0; i < 50; i++) {
          const candidateY = belowY + 25 + i * (boxHeight + 12);
          if (candidateY + boxHeight > pageHeight - 25) break;
          if (!overlaps(boxX, candidateY)) {
            boxY = candidateY;
            placed = true;
            break;
          }
        }
      }

      if (!placed) {
        console.warn("No free space for question-wise annotation details.");
        return;
      }

      occupied.push({ x: boxX, y: boxY, width: boxWidth, height: boxHeight });

      let textY = boxY + boxHeight - padding - fontSize;
      for (const line of wrapped) {
        const textWidth = font.widthOfTextAtSize(line, fontSize);
        page.drawText(line, {
          x: boxX + (boxWidth - textWidth) / 2,
          y: textY,
          size: fontSize,
          font,
          color: rgb(0, 0, 0),
        });
        textY -= lineHeight;
      }
    };

    const drawQuestionWiseAnnotation = async ({
      pdfDoc,
      page,
      annotation,
      imageWidth,
      imageHeight,
      sourceUser,
    }) => {
      const pageWidth = page.getWidth();
      const pageHeight = page.getHeight();
      const scaleX = imageWidth > 0 ? pageWidth / imageWidth : 1;
      const scaleY = imageHeight > 0 ? pageHeight / imageHeight : 1;

      const rawX = Number(annotation.x) || 0;
      const rawY = Number(annotation.y) || 0;
      const rawWidth = Number(annotation.width) || 35;
      const rawHeight = Number(annotation.height) || 35;

      const x = rawX * scaleX;
      const y = pageHeight - (rawY + rawHeight) * scaleY;
      const width = Math.max(20, rawWidth * scaleX);
      const height = Math.max(20, rawHeight * scaleY);

      const question = String(
        annotation.question ||
        annotation.questionsName ||
        annotation.markData?.questionsName ||
        ""
      );

      const rawMark = annotation.markData?.allottedMarks ??
        annotation.markData?.mark ??
        annotation.mark;
      const markValue = hasValidQuestionMark(rawMark) ? String(rawMark) : "";
      const icon = await getIcon(pdfDoc, annotation.iconUrl);
      const radius = 25;

      if (icon) {
        page.drawImage(icon, {
          x,
          y: pageHeight - (rawY + rawHeight) * scaleY,
          width,
          height,
        });
      }

      let centerX = x + width / 2;
      let centerY = y + height / 2;

      if (icon && markValue !== "") {
        centerX = x + width + radius + 15;
        if (centerX + radius > pageWidth - 25) centerX = x - radius - 15;
      }

      centerX = Math.max(radius + 25, Math.min(centerX, pageWidth - radius - 25));
      centerY = Math.max(radius + 45, Math.min(centerY, pageHeight - radius - 35));

      if (markValue !== "") {
        page.drawCircle({
          x: centerX,
          y: centerY,
          size: radius,
          borderColor: rgb(0, 0.55, 0),
          borderWidth: 3,
          borderOpacity: 1,
        });
        const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        const fontSize = 22.4;
        const markWidth = boldFont.widthOfTextAtSize(markValue, fontSize);
        page.drawText(markValue, {
          x: centerX - markWidth / 2,
          y: centerY - fontSize / 3,
          size: fontSize,
          font: boldFont,
          color: rgb(0, 0, 0),
        });
      }

      if (question) {
        const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        const questionText = `Q${question}`;
        const fontSize = 16;
        const questionWidth = boldFont.widthOfTextAtSize(questionText, fontSize);
        page.drawText(questionText, {
          x: centerX - questionWidth / 2,
          y: centerY + radius + 7,
          size: fontSize,
          font: boldFont,
          color: rgb(0, 0, 0),
        });
      }

      const role = String(annotation.role || sourceUser?.role || "User");
      const email = String(
        annotation.email ||
        annotation.evaluatorEmail ||
        annotation.markData?.email ||
        sourceUser?.email ||
        ""
      );
      const timestamp = String(
        annotation.timeStamps ||
        annotation.markTimestamp ||
        annotation.markData?.timerStamps ||
        annotation.markData?.updatedAt ||
        annotation.timestamp ||
        ""
      );

      await drawQuestionWiseDetails({
        pdfDoc,
        page,
        centerX,
        belowY: centerY - radius - 5,
        lines: [role, email, timestamp],
      });
    };

    const drawQuestionWiseStandaloneMark = async ({
      pdfDoc,
      page,
      mark,
      sourceUser,
      index,
    }) => {
      const pageWidth = page.getWidth();
      const pageHeight = page.getHeight();
      const question = String(mark.question || mark.questionsName || "");
      const rawValue = mark.allottedMarks ?? mark.mark;
      if (!hasValidQuestionMark(rawValue)) return;

      const value = String(rawValue);
      const radius = 25;
      const centerX = Math.min(220, pageWidth / 2);
      const centerY = pageHeight - 85 - index * 125;
      if (centerY - radius < 35) return;

      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      if (question) {
        const questionText = `Q${question}`;
        const questionSize = 16;
        const questionWidth = font.widthOfTextAtSize(questionText, questionSize);
        page.drawText(questionText, {
          x: centerX - questionWidth / 2,
          y: centerY + radius + 8,
          size: questionSize,
          font,
          color: rgb(0, 0, 0),
        });
      }

      page.drawCircle({
        x: centerX,
        y: centerY,
        size: radius,
        borderColor: rgb(0, 0.55, 0),
        borderWidth: 3,
        borderOpacity: 1,
      });

      const fontSize = 22.4;
      const markWidth = font.widthOfTextAtSize(value, fontSize);
      page.drawText(value, {
        x: centerX - markWidth / 2,
        y: centerY - fontSize / 3,
        size: fontSize,
        font,
        color: rgb(0, 0, 0),
      });

      await drawQuestionWiseDetails({
        pdfDoc,
        page,
        centerX,
        belowY: centerY - radius - 5,
        lines: [
          mark.role || sourceUser?.role || "User",
          mark.email || sourceUser?.email || "",
          mark.timeStamps || mark.updatedAt || "",
        ],
      });
    };

    const processBooklet = async (booklet) => {
      const barcode = booklet.barcode;
      const imageFolder = resolveImageFolder(
        path.join("extractedBooklets", safeFileName(barcode))
      );

      if (!imageFolder) {
        console.warn("⚠ Image folder missing:", barcode, "extractedBooklets");
        return null;
      }

      const imageFiles = getImageFiles(imageFolder);
      if (!imageFiles.length) {
        console.warn("⚠ No page images found:", imageFolder);
        return null;
      }

      const pdfDoc = await PDFDocument.create();
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

      const documentMeta = [];
      for (const document of booklet.documents) {
        const task = taskMap[document.taskId?.toString()];
        if (!task) {
          console.warn("⚠ Task missing for document:", document._id);
          continue;
        }

        let questionDef = null;
        const questionDefinitionId =
          document.questiondefinitionId || document.questionDefinitionId;
        if (questionDefinitionId) {
          questionDef = await QuestionDefinition.findById(questionDefinitionId).lean();
        }
        documentMeta.push({ document, task, questionDef });
      }

      const currentReassignment = reassignmentMap[barcode];
      const candidateUserIds = new Set();

      for (const meta of documentMeta) {
        if (meta.task.userId) candidateUserIds.add(meta.task.userId.toString());
        if (meta.task.evaluatorId) candidateUserIds.add(meta.task.evaluatorId.toString());
        if (meta.document.evaluatorId) candidateUserIds.add(meta.document.evaluatorId.toString());
        if (meta.document.reviewerId) candidateUserIds.add(meta.document.reviewerId.toString());
      }
      if (currentReassignment?.fromUserId) {
        candidateUserIds.add(currentReassignment.fromUserId.toString());
      }
      if (currentReassignment?.toUserId) {
        candidateUserIds.add(currentReassignment.toUserId.toString());
      }

      const annotationEntriesByPage = new Map();
      const markEntriesByPage = new Map();
      const markDataByDocumentUserQuestion = new Map();
      const seenAnnotations = new Set();
      const seenMarks = new Set();
      const allAnnotationSources = new Map();
      const questionMaxMarks = {};
      const summaryRows = [];
      const marksByUser = {};
      let totalMarks = 0;

      const markDataKey = (docId, userId, question) =>
        `${docId}|${userId || ""}|${normalizeQuestionWiseKey(question)}`;

      for (const meta of documentMeta) {
        const { document, task } = meta;
        const docId = document._id.toString();
        const directories = getAnnotationDirectories({
          document,
          task,
          reassignment: currentReassignment,
          userIdsToCheck: Array.from(candidateUserIds),
        });

        for (const relativeDirectory of directories) {
          const directory = resolveExistingPath(relativeDirectory);
          if (!fs.existsSync(directory)) continue;

          const sourceUserId = getQuestionWiseSourceUserId(relativeDirectory);
          const sourceUser = userMap[sourceUserId] || null;
          let fileNames = [];
          try {
            fileNames = fs.readdirSync(directory);
          } catch (error) {
            console.error("Cannot read question-wise annotation directory:", directory, error.message);
            continue;
          }

          for (const fileName of fileNames) {
            const fullPath = path.join(directory, fileName);
            if (!fs.statSync(fullPath).isFile()) continue;

            let json;
            try {
              const raw = fs.readFileSync(fullPath, "utf8");
              json = JSON.parse(raw);
              allAnnotationSources.set(path.relative(process.cwd(), fullPath), raw);
            } catch (error) {
              console.warn("Invalid question-wise annotation JSON:", fullPath, error.message);
              continue;
            }

            if (/^marksData\.json$/i.test(fileName)) {
              const marks = Array.isArray(json?.marks) ? json.marks : [];
              for (const mark of marks) {
                const question = mark.questionsName || mark.question;
                if (!question) continue;
                const value = mark.allottedMarks ?? mark.mark;
                if (!hasValidQuestionMark(value)) continue;

                const key = markDataKey(docId, sourceUserId, question);
                markDataByDocumentUserQuestion.set(key, {
                  ...mark,
                  question: String(question),
                  allottedMarks: value,
                  role: sourceUser?.role || "User",
                  email: sourceUser?.email || "",
                  _sourceUserId: sourceUserId,
                  _documentId: docId,
                });
              }
            }

            const pageMatch = fileName.match(/^page_(\d+)\.json$/i);
            if (pageMatch) {
              const pageNumber = Number(pageMatch[1]);
              if (!Number.isInteger(pageNumber) || pageNumber < 1) continue;
              if (!annotationEntriesByPage.has(pageNumber)) {
                annotationEntriesByPage.set(pageNumber, []);
              }

              const annotations = Array.isArray(json?.annotations) ? json.annotations : [];
              for (const annotation of annotations) {
                const enriched = {
                  ...annotation,
                  role: annotation.role || sourceUser?.role || "User",
                  email: annotation.email || annotation.evaluatorEmail || sourceUser?.email || "",
                  _sourceUserId: sourceUserId,
                  _documentId: docId,
                };

                const uniqueKey = [
                  docId,
                  sourceUserId || "",
                  pageNumber,
                  normalizeQuestionWiseKey(enriched.question || enriched.questionsName),
                  Number(enriched.x || 0).toFixed(2),
                  Number(enriched.y || 0).toFixed(2),
                  String(enriched.iconUrl || "").trim().toLowerCase(),
                  String(enriched.mark ?? ""),
                ].join("|");

                if (seenAnnotations.has(uniqueKey)) continue;
                seenAnnotations.add(uniqueKey);
                annotationEntriesByPage.get(pageNumber).push({
                  annotation: enriched,
                  sourceUser,
                });
              }
            }

            if (/^marks\.json$/i.test(fileName)) {
              const marks = Array.isArray(json?.marks) ? json.marks : [];
              for (const mark of marks) {
                const pageNumber = Number(mark.page);
                if (!Number.isInteger(pageNumber) || pageNumber < 1) continue;
                const value = mark.allottedMarks ?? mark.mark;
                if (!hasValidQuestionMark(value)) continue;
                if (!markEntriesByPage.has(pageNumber)) {
                  markEntriesByPage.set(pageNumber, []);
                }

                const enrichedMark = {
                  ...mark,
                  role: mark.role || sourceUser?.role || "User",
                  email: mark.email || sourceUser?.email || "",
                  _sourceUserId: sourceUserId,
                  _documentId: docId,
                };

                const uniqueKey = [
                  docId,
                  sourceUserId || "",
                  pageNumber,
                  normalizeQuestionWiseKey(enrichedMark.question || enrichedMark.questionsName),
                ].join("|");

                if (seenMarks.has(uniqueKey)) continue;
                seenMarks.add(uniqueKey);
                markEntriesByPage.get(pageNumber).push({
                  mark: enrichedMark,
                  sourceUser,
                });
              }
            }
          }
        }

        if (meta.questionDef) {
          const question = String(meta.questionDef.questionsName || "");
          if (question) questionMaxMarks[question] = Number(meta.questionDef.maxMarks || 0);
        }
      }

      // Pull maximum marks from marksData as well, without adding duplicate totals.
      for (const markData of markDataByDocumentUserQuestion.values()) {
        if (markData.questionsName && !markData.isSubQuestion) {
          questionMaxMarks[markData.questionsName] = Number(markData.maxMarks || 0);
        }
      }

      for (const imageName of imageFiles) {
        const pageNumber = Number(imageName.match(/\d+/)?.[0] || 0);
        if (!pageNumber) continue;

        const imagePath = path.join(imageFolder, imageName);
        const imageBytes = fs.readFileSync(imagePath);
        const image = /\.jpe?g$/i.test(imageName)
          ? await pdfDoc.embedJpg(imageBytes)
          : await pdfDoc.embedPng(imageBytes);

        const page = pdfDoc.addPage([image.width, image.height]);
        page.drawImage(image, {
          x: 0,
          y: 0,
          width: image.width,
          height: image.height,
        });

        const pageAnnotations = annotationEntriesByPage.get(pageNumber) || [];
        for (const entry of pageAnnotations) {
          const original = entry.annotation;
          const markData = markDataByDocumentUserQuestion.get(
            markDataKey(
              original._documentId,
              original._sourceUserId,
              original.question || original.questionsName
            )
          );

          const annotation = {
            ...original,
            question: original.question || original.questionsName || markData?.questionsName || "",
            mark:
              original.mark !== undefined && original.mark !== null && original.mark !== ""
                ? original.mark
                : markData?.allottedMarks,
            markData,
          };

          await drawQuestionWiseAnnotation({
            pdfDoc,
            page,
            annotation,
            imageWidth: image.width,
            imageHeight: image.height,
            sourceUser: entry.sourceUser,
          });

          const markValue = annotation.mark;
          if (hasValidQuestionMark(markValue)) {
            const email = annotation.email || entry.sourceUser?.email || "";
            const question = `Q${annotation.question || ""}`;
            const marks = Number(markValue);
            summaryRows.push({
              question,
              marks,
              maxMarks: Number(questionMaxMarks[annotation.question] || markData?.maxMarks || 0),
              page: pageNumber,
              time: annotation.timeStamps || markData?.timerStamps || markData?.updatedAt || "",
              email,
            });
            totalMarks += marks;
            const userKey = email || String(annotation._sourceUserId || "Unknown user");
            marksByUser[userKey] = (marksByUser[userKey] || 0) + marks;
          }
        }

        const pageMarks = markEntriesByPage.get(pageNumber) || [];
        const additionalMarks = pageMarks.filter(({ mark }) => {
          const markUserId = String(mark._sourceUserId || "");
          const markDocId = String(mark._documentId || "");
          const questionKey = normalizeQuestionWiseKey(mark.question || mark.questionsName);

          const representedByAnnotation = pageAnnotations.some(({ annotation }) => {
            if (
              String(annotation._sourceUserId || "") !== markUserId ||
              String(annotation._documentId || "") !== markDocId ||
              normalizeQuestionWiseKey(annotation.question || annotation.questionsName) !== questionKey
            ) {
              return false;
            }

            const markData = markDataByDocumentUserQuestion.get(
              markDataKey(markDocId, markUserId, questionKey)
            );
            const annotationValue = hasValidQuestionMark(annotation.mark)
              ? annotation.mark
              : markData?.allottedMarks;
            return hasValidQuestionMark(annotationValue);
          });

          return !representedByAnnotation;
        });

        for (const [index, entry] of additionalMarks.entries()) {
          await drawQuestionWiseStandaloneMark({
            pdfDoc,
            page,
            mark: entry.mark,
            sourceUser: entry.sourceUser,
            index,
          });

          const mark = entry.mark;
          const value = Number(mark.allottedMarks ?? mark.mark);
          if (hasValidQuestionMark(value)) {
            const question = `Q${mark.question || mark.questionsName || ""}`;
            const email = mark.email || entry.sourceUser?.email || "";
            summaryRows.push({
              question,
              marks: value,
              maxMarks: Number(questionMaxMarks[String(mark.question || mark.questionsName || "")] || mark.maxMarks || 0),
              page: pageNumber,
              time: mark.timeStamps || mark.updatedAt || "",
              email,
            });
            totalMarks += value;
            const userKey = email || String(mark._sourceUserId || "Unknown user");
            marksByUser[userKey] = (marksByUser[userKey] || 0) + value;
          }
        }
      }

      /* SUMMARY PAGE */
      const summaryPage = pdfDoc.addPage([1300, 1800]);
      const { height } = summaryPage.getSize();

      summaryPage.drawText(`Booklet Name: ${booklet.answerPdfName}`, {
        x: 50,
        y: height - 50,
        size: 20,
        font: fontBold,
      });
      summaryPage.drawText(`Schema: ${schemaType}`, {
        x: 50,
        y: height - 80,
        size: 12,
        font,
      });

      let y = height - 130;
      const headers = [
        ["Question", 50],
        ["Marks", 180],
        ["Max Marks", 280],
        ["Page", 400],
        ["Evaluator / Reviewer", 500],
        ["Time", 850],
      ];
      for (const [label, x] of headers) {
        summaryPage.drawText(label, { x, y, size: 12, font: fontBold });
      }
      y -= 30;

      for (const row of summaryRows) {
        if (y < 80) break;
        summaryPage.drawText(String(row.question), { x: 50, y, size: 10, font });
        summaryPage.drawText(String(row.marks), { x: 180, y, size: 10, font });
        summaryPage.drawText(String(row.maxMarks), { x: 280, y, size: 10, font });
        summaryPage.drawText(String(row.page), { x: 400, y, size: 10, font });
        summaryPage.drawText(String(row.email).slice(0, 48), { x: 500, y, size: 9, font });
        summaryPage.drawText(String(row.time).slice(0, 35), { x: 850, y, size: 9, font });
        y -= 20;
      }

      y -= 20;
      summaryPage.drawText("USER-WISE MARKS", {
        x: 50,
        y,
        size: 14,
        font: fontBold,
      });
      y -= 30;

      for (const [email, marks] of Object.entries(marksByUser)) {
        if (y < 60) break;
        summaryPage.drawText(`${email}: ${marks}`, {
          x: 50,
          y,
          size: 11,
          font,
        });
        y -= 20;
      }

      const maxMarks = Object.values(questionMaxMarks).reduce(
        (sum, value) => sum + Number(value || 0),
        0
      );
      y -= 25;
      summaryPage.drawText(`Total Marks: ${totalMarks}`, {
        x: 50,
        y,
        size: 14,
        font: fontBold,
      });
      summaryPage.drawText(`Maximum Marks: ${maxMarks}`, {
        x: 300,
        y,
        size: 14,
        font: fontBold,
      });

      const pdfBytes = await pdfDoc.save();
      return {
        barcode,
        pdfBytes: Buffer.from(pdfBytes),
        annotationFiles: allAnnotationSources,
        imageCount: imageFiles.length,
        annotationCount: Array.from(annotationEntriesByPage.values()).reduce(
          (sum, entries) => sum + entries.length,
          0
        ),
        totalMarks,
        marksByUser,
      };
    };

    /* ============================================================
       14. PROCESS ALL QUESTION-WISE BOOKLETS
    ============================================================ */

    const limit = pLimit(3);

    const processedResults = await Promise.all(
      groupedBooklets.map((booklet) =>
        limit(async () => {
          try {
            return await processBooklet(booklet);
          } catch (error) {
            console.error(
              "❌ Booklet processing failed:",
              booklet.barcode,
              error,
            );

            return {
              barcode: booklet.barcode,
              error: error.message,
            };
          }
        }),
      ),
    );

    const successfulResults = processedResults.filter(
      (result) => result && Buffer.isBuffer(result.pdfBytes),
    );

    console.log("✅ Successfully generated PDFs:", successfulResults.length);

    console.log(
      "❌ Failed PDFs:",
      processedResults.length - successfulResults.length,
    );

    /* ============================================================
       15. DO NOT CREATE EMPTY ZIP
    ============================================================ */

    if (!successfulResults.length) {
      return res.status(404).json({
        message:
          "No booklet PDFs could be generated. Check image folder paths and extracted page images.",
        schemaType,
        totalBooklets: groupedBooklets.length,
        failedBooklets: processedResults.map((item) => ({
          barcode: item?.barcode,
          error: item?.error || "Page images not found.",
        })),
      });
    }

    /* ============================================================
       16. CREATE ZIP
    ============================================================ */

    archive = archiver("zip", {
      zlib: {
        level: 6,
      },
    });

    archive.on("warning", (error) => {
      console.warn("⚠ ZIP warning:", error.message);
    });

    archive.on("error", (error) => {
      console.error("❌ ZIP error:", error);

      if (!res.headersSent) {
        res.status(500).json({
          message: "Failed to create ZIP.",
          error: error.message,
        });
      } else {
        res.destroy(error);
      }
    });

    res.setHeader("Content-Type", "application/zip");

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeFileName(subjectCode)}_completed_booklets.zip"`,
    );

    archive.pipe(res);

    /* ============================================================
       17. ADD GENERATED QUESTION-WISE PDFs
    ============================================================ */

    for (const result of successfulResults) {
      const folderName = safeFileName(result.barcode);

      archive.append(result.pdfBytes, {
        name: `${folderName}/${folderName}.pdf`,
      });

      for (const [filePath, raw] of result.annotationFiles) {
        const safeRelativePath = filePath
          .split(path.sep)
          .map(safeFileName)
          .join("/");

        archive.append(Buffer.from(raw, "utf8"), {
          name: `${folderName}/annotation_data/${safeRelativePath}`,
        });
      }

      archive.append(
        Buffer.from(
          JSON.stringify(
            {
              barcode: result.barcode,
              schemaType,
              totalMarks: result.totalMarks,
              imageCount: result.imageCount,
              annotationCount: result.annotationCount,
              marksByUser: result.marksByUser,
            },
            null,
            2,
          ),
        ),
        {
          name: `${folderName}/marks_summary.json`,
        },
      );
    }

    /* ============================================================
       18. ADD FAILED BOOKLET REPORT
    ============================================================ */

    const failedResults = processedResults.filter(
      (result) => !result || !Buffer.isBuffer(result.pdfBytes),
    );

    if (failedResults.length) {
      archive.append(
        Buffer.from(
          JSON.stringify(
            failedResults.map((result) => ({
              barcode: result?.barcode || "",
              error:
                result?.error ||
                "Image folder missing or no page images found.",
            })),
            null,
            2,
          ),
        ),
        {
          name: "failed_booklets.json",
        },
      );
    }

    /* ============================================================
       19. FINALIZE ZIP
    ============================================================ */

    await archive.finalize();

    archiveFinalized = true;

    console.log("==================================================");
    console.log("🎉 BOOKLET DOWNLOAD COMPLETED");
    console.log("📘 Schema:", schemaType);
    console.log("📦 Generated PDFs:", successfulResults.length);
    console.log("❌ Failed:", failedResults.length);
    console.log("==================================================");
  } catch (error) {
    console.error("❌ DOWNLOAD COMPLETED BOOKLETS ERROR:", error);

    if (archive && !archiveFinalized) {
      try {
        await archive.abort();
      } catch (abortError) {
        console.error("ZIP abort error:", abortError.message);
      }
    }

    if (!res.headersSent) {
      return res.status(500).json({
        message: "Failed to download booklets.",
        error: error.message,
      });
    }

    if (!res.destroyed) {
      res.destroy(error);
    }
  }
};

const downloadSubjectCsv = async (req, res) => {
  try {
    const { subjectCode } = req.params;

    console.log("Selected Subject Code:", subjectCode);

    if (!subjectCode) {
      return res.status(400).json({
        success: false,
        message: "Subject code is required.",
      });
    }

    // New folder structure:
    // opticView/{subjectCode}/csv/
    const csvFolder = path.join(process.cwd(), "opticView", subjectCode, "csv");

    if (!fs.existsSync(csvFolder)) {
      return res.status(404).json({
        success: false,
        message: "CSV folder not found.",
      });
    }

    const csvFiles = fs.readdirSync(csvFolder).filter((file) => {
      const filePath = path.join(csvFolder, file);

      return (
        fs.statSync(filePath).isFile() &&
        path.extname(file).toLowerCase() === ".csv"
      );
    });

    if (csvFiles.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No CSV file found.",
      });
    }

    // Download first CSV found
    const csvFile = csvFiles[0];
    const csvPath = path.join(csvFolder, csvFile);

    return res.download(csvPath, csvFile, (err) => {
      if (err) {
        console.error("CSV download failed:", err);

        if (!res.headersSent) {
          return res.status(500).json({
            success: false,
            message: "Failed to download CSV.",
          });
        }
      }
    });
  } catch (error) {
    console.error("Error downloading CSV:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error.",
      error: error.message,
    });
  }
};

// const getCompletedBooklets = async (req, res) => {
//   const { id } = req.params;

//   try {
//     if (!isValidObjectId(id)) {
//       return res.status(400).json({ message: "Invalid task ID." });
//     }

//     const task = await Task.findById(id).populate("userId", "email");

//     if (!task) {
//       return res.status(404).json({ message: "Task not found" });
//     }

//     const booklets = await AnswerPdf.find({ taskId: task._id, status: true });

//     if (booklets.length === 0) {
//       return res.status(404).json({ message: "No completed booklets found" });
//     }

//     // Fetch all tasks for the subject and map user emails to taskIds
//     const tasks = await Task.find({ subjectCode: task.subjectCode }).populate(
//       "userId",
//       "email"
//     );
//     const taskUserMap = tasks.reduce((map, t) => {
//       if (t.userId && t.userId.email) {
//         map[t._id] = t.userId.email;
//       }
//       return map;
//     }, {});

//     // Construct results with evaluator details
//     const results = booklets.map((booklet) => ({
//       answerPdfId: booklet._id,
//       evaluatedBy: taskUserMap[booklet.taskId] || "Unknown",
//     }));

//     // Set up the response headers for streaming the ZIP file
//     res.setHeader("Content-Type", "application/zip");
//     res.setHeader(
//       "Content-Disposition",
//       `attachment; filename=${task.subjectCode}_completedBooklets.zip`
//     );

//     // Create the ZIP archive and pipe it to the response
//     const archive = archiver("zip", { zlib: { level: 9 } });
//     archive.pipe(res);

//     // Process each booklet and add to the ZIP
//     for (const booklet of booklets) {
//       const bookletFolder = path.join(
//         __dirname,
//         `completedFolder/${task.subjectCode}/${booklet.answerPdfName}`
//       );

//       if (!fs.existsSync(bookletFolder)) {
//         return res.status(404).json({
//           message: `Folder not found for booklet: ${booklet.answerPdfName}`,
//         });
//       }

//       const images = fs
//         .readdirSync(bookletFolder)
//         .filter((file) => file.endsWith(".png"))
//         .sort((a, b) => {
//           const numA = parseInt(a.split("_")[1].split(".")[0], 10);
//           const numB = parseInt(b.split("_")[1].split(".")[0], 10);
//           return numA - numB;
//         });

//       if (images.length === 0) {
//         return res.status(404).json({
//           message: `No images found in folder for booklet: ${booklet.answerPdfName}`,
//         });
//       }

//       // Fetch marks data for this booklet for every question Id
//       const marksData = await Marks.find({ answerPdfId: booklet._id });
//       const questionDefinitions = await QuestionDefinition.find({
//         _id: { $in: marksData.map((m) => m.questionDefinitionId) },
//       });

//       // Generate the PDF for this booklet
//       const pdfBuffer = await generatePdfBuffer(
//         images,
//         bookletFolder,
//         booklet.answerPdfName,
//         results,
//         marksData,
//         questionDefinitions
//       );

//       // Add the PDF buffer to the ZIP archive
//       archive.append(pdfBuffer, { name: `${booklet.answerPdfName}.pdf` });
//     }

//     // Finalize the ZIP archive
//     await archive.finalize();
//   } catch (error) {
//     console.error("Error fetching completed booklets:", error);
//     res.status(500).json({
//       message: "Failed to fetch and process completed booklets.",
//       error: error.message,
//     });
//   }
// };

// Helper function to generate a PDF from images
// const generatePdfBuffer = async (
//   images,
//   bookletFolder,
//   bookletName,
//   results,
//   marksData,
//   questionDefinitions
// ) => {
//   return new Promise((resolve, reject) => {
//     const pdfBuffers = [];
//     const doc = new PDFDocument();

//     doc.on("data", (chunk) => pdfBuffers.push(chunk));
//     doc.on("end", () => resolve(Buffer.concat(pdfBuffers)));
//     doc.on("error", (err) => reject(err));

//     for (const image of images) {
//       const imagePath = path.join(bookletFolder, image);
//       doc.image(imagePath, 0, 0, {
//         fit: [doc.page.width, doc.page.height],
//       });
//       doc.addPage();
//     }

//     // Add the summary page
//     doc.addPage();

//     // Add booklet name at the top
//     doc.fontSize(18).text(`Booklet Name: ${bookletName || "N/A"}`, {
//       align: "center",
//       underline: true,
//     });

//     doc.moveDown(2);

//     const startX = 50;
//     const startY = doc.y;
//     const rowHeight = 25;
//     const columnWidths = [80, 80, 80, 150, 150];

//     const columns = [
//       { title: "Question", x: startX, width: columnWidths[0] },
//       { title: "Marks", x: startX + columnWidths[0], width: columnWidths[1] },
//       {
//         title: "Page No.",
//         x: startX + columnWidths[0] + columnWidths[1],
//         width: columnWidths[2],
//       },
//       {
//         title: "Time",
//         x: startX + columnWidths[0] + columnWidths[1] + columnWidths[2],
//         width: columnWidths[3],
//       },
//       {
//         title: "Evaluator",
//         x:
//           startX +
//           columnWidths[0] +
//           columnWidths[1] +
//           columnWidths[2] +
//           columnWidths[3],
//         width: columnWidths[4],
//       },
//     ];

//     // Add table headers
//     doc.fontSize(12).font("Helvetica-Bold");
//     for (const column of columns) {
//       doc.text(column.title, column.x, startY, {
//         width: column.width,
//         align: "left",
//       });
//     }
//     // Add rows from marks data
//     doc.fontSize(10).font("Helvetica");
//     marksData.forEach((mark, index) => {
//       const question = questionDefinitions.find(
//         (q) => q._id.toString() === mark.questionDefinitionId.toString()
//       );
//       const rowY = startY + (index + 1) * rowHeight;

//       doc.text(`Q${question?.questionsName}` || "N/A", columns[0].x, rowY, {
//         width: columns[0].width,
//         align: "left",
//       });
//       doc.text(mark.allottedMarks, columns[1].x, rowY, {
//         width: columns[1].width,
//         align: "left",
//       });
//       doc.text(index + 2, columns[2].x, rowY, {
//         width: columns[2].width,
//         align: "left",
//       });
//       doc.text(mark.timerStamps || "N/A", columns[3].x, rowY, {
//         width: columns[3].width,
//         align: "left",
//       });
//       doc.text(results[0]?.evaluatedBy || "N/A", columns[4].x, rowY, {
//         width: columns[4].width,
//         align: "left",
//       });
//     });

//     // Calculate Total Marks
//     const totalMarks = marksData.reduce(
//       (sum, mark) => sum + (Number(mark.allottedMarks) || 0),
//       0
//     );

//     // Print Total Marks at the bottom-right corner
//     const totalMarksText = `Total Marks: ${totalMarks}`;
//     const totalMarksX =
//       startX + columnWidths.reduce((sum, width) => sum + width, 0) - 200;
//     const totalMarksY = startY + (marksData.length + 1) * rowHeight + 20;

//     doc
//       .fontSize(12)
//       .font("Helvetica-Bold")
//       .text(totalMarksText, totalMarksX, totalMarksY, {
//         width: 150,
//         align: "right",
//       });

//     doc.end();
//   });
// };

// const generatePdfBuffer = async (images, bookletFolder, bookletName, results, marksData, questionDefinitions) => {
//     return new Promise((resolve, reject) => {
//         const pdfBuffers = [];
//         const doc = new PDFDocument();

//         doc.on("data", (chunk) => pdfBuffers.push(chunk));
//         doc.on("end", () => resolve(Buffer.concat(pdfBuffers)));
//         doc.on("error", (err) => reject(err));

//         // Add all images to the PDF
//         for (const image of images) {
//             const imagePath = path.join(bookletFolder, image);
//             doc.image(imagePath, 0, 0, {
//                 fit: [doc.page.width, doc.page.height],
//             });
//             doc.addPage();
//         }

//         // Add the summary page
//         doc.addPage();

//         // Add booklet name at the top
//         doc.fontSize(18).text(`Booklet Name: ${bookletName || "N/A"}`, {
//             align: "center",
//             underline: true,
//         });

//         doc.moveDown(2);

//         const startX = 50;
//         const startY = doc.y;
//         const rowHeight = 25;
//         const columnWidths = [80, 80, 150, 150]; // Removed the column for Page No.
//         // The column widths are adjusted accordingly

//         const columns = [
//             { title: "Question", x: startX, width: columnWidths[0] },
//             { title: "Marks", x: startX + columnWidths[0], width: columnWidths[1] },
//             // { title: "Page No.", x: startX + columnWidths[0] + columnWidths[1], width: columnWidths[2] }, // Removed Page No.
//             { title: "Time", x: startX + columnWidths[0] + columnWidths[1], width: columnWidths[2] },
//             { title: "Evaluator", x: startX + columnWidths[0] + columnWidths[1] + columnWidths[2], width: columnWidths[3] },
//         ];

//         // Add table headers
//         doc.fontSize(12).font("Helvetica-Bold");
//         for (const column of columns) {
//             doc.text(column.title, column.x, startY, { width: column.width, align: "left" });
//         }

//         // Add rows from marks data
//         doc.fontSize(10).font("Helvetica");
//         marksData.forEach((mark, index) => {
//             const question = questionDefinitions.find(q => q._id === mark.questionDefinitionId);
//             const rowY = startY + (index + 1) * rowHeight;

//             doc.text(question?.questionsName || `Q${index + 1}`, columns[0].x, rowY, { width: columns[0].width, align: "left" });
//             doc.text(mark.allottedMarks, columns[1].x, rowY, { width: columns[1].width, align: "left" });
//             // doc.text(index + 1, columns[2].x, rowY, { width: columns[2].width, align: "left" }); // Commented out Page No.
//             doc.text(mark.timerStamps || "N/A", columns[2].x, rowY, { width: columns[2].width, align: "left" });
//             doc.text(results[0]?.evaluatedBy || "N/A", columns[3].x, rowY, { width: columns[3].width, align: "left" });
//         });

//         // Calculate Total Marks
//         const totalMarks = marksData.reduce((sum, mark) => sum + (Number(mark.allottedMarks) || 0), 0);

//         // Print Total Marks at the bottom-right corner
//         const totalMarksText = `Total Marks: ${totalMarks}`;
//         const totalMarksX = startX + columnWidths.reduce((sum, width) => sum + width, 0) - 200;
//         const totalMarksY = startY + (marksData.length + 1) * rowHeight + 20;

//         doc.fontSize(12).font("Helvetica-Bold").text(totalMarksText, totalMarksX, totalMarksY, {
//             width: 150,
//             align: "right",
//         });

//         doc.end();
//     });
// };

export {
  generateResult,
  getPreviousResult,
  downloadResultByName,
  getCompletedBooklets,
  downloadCompletedBooklets,
  downloadSubjectCsv,
};
