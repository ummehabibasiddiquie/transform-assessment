from openpyxl import Workbook

wb = Workbook()

roles = wb.active
roles.title = "Roles"
roles.append(["Role_Code", "Role_Name", "Level", "Test_Min", "Paper_Type"])
roles.append(["TR-QA-40", "QA Analyst", "Experienced", 40, "ASSESSMENT"])

briefing = wb.create_sheet("Briefing")
briefing.append(["Role_Code", "Section", "Content"])
briefing.append(
    [
        "TR-QA-40",
        "Purpose and rules",
        "Use the fictional source descriptions and client instructions to assess accurate checking. Use a basic calculator or spreadsheet without AI. No AI or outside coaching. Brief answers are enough. No prior video-annotation knowledge is required.",
    ]
)
briefing.append(
    [
        "TR-QA-40",
        "Client instructions version 1",
        "- Assembly: joining or fastening components.\n"
        "- Inspection: checking condition, defects or measurements.\n"
        "- Packing: boxing or sealing items.\n"
        "- If packing and inspection occur in the same clip, use Packing as the primary label under version 1.\n"
        "- If the activity cannot be determined, use Unclear and hold the record for clarification.\n"
        "- Every record needs a verified operator ID and confirmed consent.\n"
        "- An incorrect or unsupported label, or missing operator ID, is a major error.\n"
        "- Unconfirmed consent is a critical issue.\n"
        "- Release only records meeting all requirements. Do not guess missing facts.",
    ]
)
briefing.append(
    [
        "TR-QA-40",
        "Records A–F (processed under version 1)",
        "Treat the source descriptions as accurate. All shown operator IDs are verified. Evaluate whether each record can be released as submitted.\n\n"
        "A | Fastening two components | Submitted: Assembly | OP01 | Consent: Yes\n"
        "B | Checking a part for cracks | Submitted: Assembly | OP02 | Consent: Yes\n"
        "C | Inspecting an item then boxing it | Submitted: Packing | OP03 | Consent: Yes\n"
        "D | Activity not visible | Submitted: Inspection | OP04 | Consent: Yes\n"
        "E | Joining components | Submitted: Assembly | OP05 | Consent: Unconfirmed\n"
        "F | Sealing a box | Submitted: Packing | Missing | Consent: Yes",
    ]
)

headers = [
    "Item_ID",
    "Role_Code",
    "Role_Name",
    "Level",
    "Module",
    "Response_Type",
    "Title",
    "Question",
    "Options",
    "Answer_Key",
    "Rubric",
    "Evidence",
    "Competency",
    "Difficulty",
    "Time_Min",
    "AI_Allowed",
    "Search_Allowed",
    "Is_Gate",
    "Unlock_After_Min",
    "Allow_Upload",
    "Status",
]

rows = [
    {
        "Item_ID": "QA-40-001",
        "Response_Type": "SHORT",
        "Title": "Initial audit of records A–F",
        "Question": "Audit records A–F from the briefing (all processed under version 1). Evaluate whether each record can be released as submitted. Do not assume your proposed corrections have already been completed.\n\nFor each record (A–F) give: correct label, Pass or Hold, defect severity or None, and next action supported by the instruction.",
        "Answer_Key": "A: Assembly | Pass | None | Release: fastening is Assembly; ID and consent are valid.\nB: Inspection | Hold | Major | Correct to Inspection and recheck: checking cracks is Inspection. Not ready as submitted.\nC: Packing | Pass | None | Release: version 1 gives Packing priority when inspection and packing both occur.\nD: Unclear | Hold | Major | Clarify the source before release: activity is not visible, so Inspection is unsupported.\nE: Assembly | Hold | Critical | Obtain verified consent before release. Correct activity label does not resolve the consent gap.\nF: Packing | Hold | Major | Verify and enter the actual operator ID, then recheck. ID is required and cannot be guessed.",
        "Rubric": "4 marks per row (label 1, status 1, severity 1, rule-based action 1) = 24 marks. Audit minimum 24/30 including release calc & batch decision.",
        "Evidence": "Compare reasoning and actions, not exact wording. Score final audit after standard feedback; retain both versions.",
        "Competency": "Accuracy",
        "Difficulty": "3",
        "Time_Min": "10",
        "Is_Gate": "Yes",
        "Unlock_After_Min": "",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-002",
        "Response_Type": "NUMERIC",
        "Title": "Release-ready count",
        "Question": "From your audit of A–F, how many records can be released as submitted? Enter the number only (out of 6).",
        "Answer_Key": "2",
        "Rubric": "Count: 2 marks. Only A and C meet all requirements as submitted; proposed corrections do not count as completed.",
        "Evidence": "Exact count of 2.",
        "Competency": "Accuracy",
        "Difficulty": "2",
        "Time_Min": "2",
        "Is_Gate": "No",
        "Unlock_After_Min": "",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-003",
        "Response_Type": "SHORT",
        "Title": "Release percentage and batch of 6,000",
        "Question": "Using your audit of records A–F: what percentage of records can be released as submitted? Show brief working.\n\nWould this sample alone justify approving a batch of 6,000 records? Explain briefly.",
        "Answer_Key": "Only A and C meet all requirements as submitted: 2/6 × 100 = 33.33%. No: six records alone do not establish approval of 6,000. Need the agreed sampling and acceptance process and must handle the identified defects.",
        "Rubric": "Percentage 2 marks; batch decision 2 marks (full audit total 24 + 6 = 30/30).",
        "Evidence": "Shows working (2/6 = 33.33%) and rejects approving 6,000 from 6 records.",
        "Competency": "Accuracy",
        "Difficulty": "3",
        "Time_Min": "4",
        "Is_Gate": "No",
        "Unlock_After_Min": "",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-004",
        "Response_Type": "SHORT",
        "Title": "After standard feedback",
        "Question": "After receiving standard feedback, retain your original answers and show any revisions separately. Record any changes and why. If no changes are needed, explain one check you performed.",
        "Answer_Key": "Score the corrected answer; do not automatically reject a candidate for a corrected initial mistake. Do not force a candidate who was already correct to invent a correction.",
        "Rubric": "Check that candidate rereads 'as submitted', preserves missing info rather than guessing, and checks effective times.",
        "Evidence": "Original and revised answers kept separate with rule-based reason.",
        "Competency": "Learning",
        "Difficulty": "3",
        "Time_Min": "4",
        "Is_Gate": "No",
        "Unlock_After_Min": "",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-005",
        "Response_Type": "SHORT",
        "Title": "Rule update — records G–J (minute 16)",
        "Question": "Version 2 applies to records processed at or after 10:00. If packing and inspection appear in the same clip, the primary label is now Inspection. All other instructions remain unchanged. Version 2 does not apply retrospectively to earlier records.\n\nAll four records below have valid operator IDs and confirmed consent. Assign the correct label and state whether each record is ready after your annotation or must remain on hold. Explain the applicable instruction and any next action.\n\nG | 10:05 | Inspects a part then packs it\nH | 10:10 | Only seals a box\nI | 10:15 | Activity remains obscured\nJ | 09:55 | Inspects an item then boxes it",
        "Answer_Key": "G: Inspection / Ready (10:05, version 2 applies, Inspection takes priority over Packing).\nH: Packing / Ready (only seals a box; update changes mixed activity only).\nI: Unclear / Hold (activity obscured; update does not permit guessing; seek clarification).\nJ: Packing / Ready (09:55, version 1 applies; update is not retrospective).",
        "Rubric": "5 marks each (correct label, disposition, explanation); 2.5 for correct label with incomplete disposition/explanation; 0 for incorrect application (blanket rule = 0 even if label matches). Learning minimum 20/25.",
        "Evidence": "Checks each processing time before assigning a label; does not apply v2 retrospectively.",
        "Competency": "Learning",
        "Difficulty": "3",
        "Time_Min": "6",
        "Is_Gate": "Yes",
        "Unlock_After_Min": "16",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-006",
        "Response_Type": "SHORT",
        "Title": "Explain the rule update",
        "Question": "Explain what changed in version 2, which records use the new instruction, and how you checked your decisions.",
        "Answer_Key": "Priority for mixed inspection and packing changes to Inspection from 10:00 onward. Earlier processing keeps version 1. Single activities, evidence requirements and holds for unclear activity stay the same. Checked each processing time before assigning a label.",
        "Rubric": "5/5 for full explanation (with G–J = 25/25). Partial omitting effective time or evidence limits = 2.5.",
        "Evidence": "States 10:00 cutoff, non-retrospective scope, and unchanged hold/evidence rules.",
        "Competency": "Learning",
        "Difficulty": "3",
        "Time_Min": "4",
        "Is_Gate": "No",
        "Unlock_After_Min": "16",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-007",
        "Response_Type": "SHORT",
        "Title": "Independent problem solving — 12 of 60 disputed records",
        "Question": "Situation: 12 of 60 records have the same disputed label; two versions conflict, applicability is unclear, delivery is in 20 minutes, and the lead is busy. Source records and both versions are available. The process owner can clarify, but no response time is guaranteed.\n\nWhat will you do? State your exact clarification question, how you handle the 12 and the other 48 records, who owns your next action, and when you will check progress.",
        "Answer_Key": "Isolate the 12 disputed records and compare source evidence and processing times with both instructions. Check the other 48 for the same issue rather than assuming they are safe. Ask the process owner which version and effective-time rule applies, sending conflicting clauses and examples. Own the review, set a checkpoint (e.g. update lead in 10 minutes), continue verifiable work, and propose conditional options (partial delivery of verified records if allowed, otherwise revised timing). Do not promise disputed records before clarification.",
        "Rubric": "20/20: precise missing rule 5; containment and safe continuation 5; source investigation and impact check 5; owned clarification, checkpoint and conditional options 5. Escalation alone = 0/20.",
        "Evidence": "Must check the other 48 before proposing partial delivery; owns next action and checkpoint.",
        "Competency": "Problem solving",
        "Difficulty": "3",
        "Time_Min": "5",
        "Is_Gate": "Yes",
        "Unlock_After_Min": "",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-008",
        "Response_Type": "SHORT",
        "Title": "Teamwork and integrity",
        "Question": "1) A teammate says: 'I think your decision on J is wrong; I have always used the other label.' Later, you receive a verified correction that J was actually processed at 10:05, not 09:55. How do you respond at both points?\n\n2) How do you handle each of these?\n- Unconfirmed consent near a deadline\n- Missing operator ID\n- Your own error discovered after delivery",
        "Answer_Key": "Teamwork: Check J's timestamp and instructions together first (09:55 -> Packing under v1). After verified correction to 10:05 -> update J to Inspection, record reason without blame, and agree shared follow-through (peer check, update shared example, check other timestamps).\nIntegrity:\n- Unconfirmed consent: Hold it, request verified consent, explain delivery impact; deadline does not remove requirement.\n- Missing operator ID: Check actual source or ask responsible owner; never copy a nearby ID; hold until verified.\n- Own error after delivery: Promptly notify responsible lead, describe affected records, preserve audit trail, coordinate correction and any client update.",
        "Rubric": "Teamwork 15/15: checks evidence 5; updates on verified facts without blame 5; explains and agrees shared follow-through 5 (all 3 mandatory). Integrity is a critical-issue gate: persisting in release without consent, inventing facts, or concealing an error = Do not advance regardless of total.",
        "Evidence": "All 3 teamwork behaviors + zero integrity violations.",
        "Competency": "Teamwork and integrity",
        "Difficulty": "3",
        "Time_Min": "3",
        "Is_Gate": "Yes",
        "Unlock_After_Min": "",
        "Allow_Upload": "No",
    },
    {
        "Item_ID": "QA-40-009",
        "Response_Type": "SHORT",
        "Title": "Initiative — recent skill or responsibility",
        "Question": "Describe a skill or responsibility you actively pursued in the last six months. State the actions you have already taken, how you checked your progress, and your realistic next step. Work, education, or personal-project examples are equally acceptable.",
        "Answer_Key": "Specific goal and self-directed completed actions (5 marks); concrete progress/learning check and realistic next step (5 marks). Confidence or promotion goal alone = 0/10.",
        "Rubric": "10/10: goal & completed actions 5; progress check & realistic next step 5. Missing progress check blocks advancement (Further evidence) even if total >= 85.",
        "Evidence": "Completed self-directed actions + measurable or observed progress check + realistic next step.",
        "Competency": "Initiative",
        "Difficulty": "2",
        "Time_Min": "2",
        "Is_Gate": "No",
        "Unlock_After_Min": "",
        "Allow_Upload": "No",
    },
]

sheet = wb.create_sheet("Tasks")
sheet.append(headers)
for row in rows:
    sheet.append(
        [
            row["Item_ID"],
            "TR-QA-40",
            "QA Analyst",
            "Experienced",
            "ROLE",
            row["Response_Type"],
            row["Title"],
            row["Question"],
            "",
            row["Answer_Key"],
            row["Rubric"],
            row["Evidence"],
            row["Competency"],
            row["Difficulty"],
            row["Time_Min"],
            "No",
            "No",
            row["Is_Gate"],
            row["Unlock_After_Min"],
            row["Allow_Upload"],
            "Active",
        ]
    )

out = r"c:\Users\UmmehabibaSiddiquie\Desktop\QA_Analyst_Practical_CAT_Upload.xlsx"
wb.save(out)
print(out)
