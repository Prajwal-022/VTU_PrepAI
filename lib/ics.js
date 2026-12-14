// Generate an .ics calendar file for study tasks and exam dates with reminders.

function escapeIcsText(str) {
  return String(str || "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function formatIcsDate(dateStr) {
  return String(dateStr || "").replace(/-/g, "");
}

function formatIcsDateTimeLocal(dateStr, hour = 19, minute = 0) {
  const d = formatIcsDate(dateStr);
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return `${d}T${hh}${mm}00`;
}

export function buildStudyPlanIcs({ tasks = [], exams = [], preferredStudyTime = "evening" }) {
  const studyHour =
    preferredStudyTime === "morning"
      ? 7
      : preferredStudyTime === "afternoon"
      ? 14
      : preferredStudyTime === "night"
      ? 21
      : 19;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VTU Study Coach//Study Plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  const nowStamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

  for (const exam of exams) {
    if (!exam.exam_date) continue;
    const dt = formatIcsDate(exam.exam_date);
    lines.push(
      "BEGIN:VEVENT",
      `UID:exam-${exam.id || dt}@vtustudycoach`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${dt}`,
      `SUMMARY:${escapeIcsText(`VTU Exam: ${exam.subject_code || ""} ${exam.exam_name || ""}`.trim())}`,
      `DESCRIPTION:${escapeIcsText("VTU Semester End Examination")}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:VTU Exam Tomorrow",
      "TRIGGER:-P1D",
      "END:VALARM",
      "END:VEVENT"
    );
  }

  for (const task of tasks) {
    if (task.completed || !task.due_date) continue;
    const start = formatIcsDateTimeLocal(task.due_date, studyHour, 0);
    const end = formatIcsDateTimeLocal(task.due_date, studyHour + 1, 0);
    lines.push(
      "BEGIN:VEVENT",
      `UID:task-${task.id}@vtustudycoach`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${escapeIcsText(task.title)}`,
      `DESCRIPTION:${escapeIcsText(
        task.module_number ? `VTU Study Coach · Module ${task.module_number}` : "VTU Study Coach task"
      )}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(task.title)}`,
      "TRIGGER:-PT15M",
      "END:VALARM",
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
