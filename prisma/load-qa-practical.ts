import { readFileSync } from "fs";
import { PrismaClient } from "@prisma/client";
import { importQuestionSheet, questionFileBlocker } from "../src/lib/question-sheet";

const FILE = "c:\\Users\\UmmehabibaSiddiquie\\Desktop\\QA_Analyst_Practical_CAT_Upload.xlsx";

async function main() {
  const prisma = new PrismaClient();
  try {
    const buffer = readFileSync(FILE);
    const blocked = questionFileBlocker(buffer, 0);
    if (blocked) {
      throw new Error(blocked);
    }
    const imported = await importQuestionSheet(prisma, buffer, "add");
    console.log("IMPORTED:", JSON.stringify(imported, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
