"use client";

// Generates A4 PDFs matching ADA_Repeated_Questions.pdf using @react-pdf/renderer and DejaVu Sans.

function ordinalSemester(sem) {
  const n = Number(sem);
  if (!n) return "";
  if (n === 1) return "1st";
  if (n === 2) return "2nd";
  if (n === 3) return "3rd";
  return `${n}th`;
}

export async function generateReportPdfBlob({
  subject,
  report,
  singleModuleNumber = null,
}) {
  const ReactPDF = await import("@react-pdf/renderer");
  const React = (await import("react")).default;
  const { Document, Page, Text, View, StyleSheet, Font, pdf } = ReactPDF;

  Font.register({
    family: "DejaVuSans",
    fonts: [
      { src: "/fonts/DejaVuSans.ttf", fontWeight: "normal" },
      { src: "/fonts/DejaVuSans-Bold.ttf", fontWeight: "bold" },
    ],
  });

  const styles = StyleSheet.create({
    page: {
      fontFamily: "DejaVuSans",
      fontSize: 9.5,
      paddingTop: 32,
      paddingBottom: 36,
      paddingHorizontal: 32,
      backgroundColor: "#ffffff",
      color: "#111827",
    },
    title: {
      fontSize: 15,
      fontWeight: "bold",
      color: "#0d47a1",
      textAlign: "center",
      marginBottom: 3,
    },
    subtitle: {
      fontSize: 9,
      color: "#4b5563",
      textAlign: "center",
      marginBottom: 8,
    },
    topRule: {
      height: 1.5,
      backgroundColor: "#0d47a1",
      marginBottom: 14,
    },
    moduleBlock: {
      marginBottom: 14,
    },
    moduleHeaderBar: {
      paddingVertical: 6,
      paddingHorizontal: 10,
      marginBottom: 6,
    },
    moduleHeaderText: {
      fontSize: 10.5,
      fontWeight: "bold",
      color: "#ffffff",
    },
    tableHeaderRow: {
      flexDirection: "row",
      paddingVertical: 5,
      paddingHorizontal: 6,
      borderWidth: 0.75,
      borderColor: "#d1d5db",
    },
    tableHeaderText: {
      fontSize: 8.5,
      fontWeight: "bold",
      color: "#ffffff",
    },
    row: {
      flexDirection: "row",
      borderLeftWidth: 0.75,
      borderRightWidth: 0.75,
      borderBottomWidth: 0.75,
      borderColor: "#d1d5db",
      paddingVertical: 5,
      paddingHorizontal: 6,
    },
    colNum: {
      width: "6%",
      textAlign: "center",
      paddingRight: 4,
    },
    colQuestion: {
      width: "72%",
      paddingRight: 8,
    },
    colFreq: {
      width: "22%",
      textAlign: "center",
      justifyContent: "center",
    },
    qText: {
      fontSize: 8.8,
      lineHeight: 1.35,
      color: "#111827",
    },
    appearedText: {
      fontSize: 7.8,
      lineHeight: 1.3,
      color: "#6b7280",
      marginTop: 2,
    },
    freqText: {
      fontSize: 8.3,
      fontWeight: "bold",
      lineHeight: 1.25,
    },
    footerBox: {
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: 0.75,
      borderColor: "#d1d5db",
    },
    footerLine: {
      fontSize: 7.8,
      color: "#4b5563",
      lineHeight: 1.4,
      marginBottom: 2,
    },
    pageNum: {
      position: "absolute",
      bottom: 14,
      right: 32,
      fontSize: 7.5,
      color: "#9ca3af",
    },
  });

  const sections = singleModuleNumber
    ? report.sections.filter((s) => s.module_number === singleModuleNumber)
    : report.sections;

  const semLabel = ordinalSemester(subject?.semester);
  const schemeLabel = subject?.scheme === "2025" ? "2025 Scheme" : "CBCS Scheme";

  const doc = React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: "A4", style: styles.page },
      React.createElement(
        Text,
        { style: styles.title },
        `${subject?.name || "VTU Subject"} (${subject?.code || ""})`
      ),
      React.createElement(
        Text,
        { style: styles.subtitle },
        `${semLabel ? `${semLabel} Sem B.E. · ` : ""}${schemeLabel} · Module-wise Repeated Questions`
      ),
      React.createElement(View, { style: styles.topRule }),

      ...sections.map((section) =>
        React.createElement(
          View,
          { key: `mod-${section.module_number}`, style: styles.moduleBlock },
          React.createElement(
            View,
            {
              style: [
                styles.moduleHeaderBar,
                { backgroundColor: section.color.hex },
              ],
            },
            React.createElement(
              Text,
              { style: styles.moduleHeaderText },
              `Module ${section.module_number} – ${section.module_title}`
            )
          ),
          React.createElement(
            View,
            {
              fixed: true,
              style: [
                styles.tableHeaderRow,
                { backgroundColor: section.color.hex },
              ],
            },
            React.createElement(
              Text,
              { style: [styles.tableHeaderText, styles.colNum] },
              "#"
            ),
            React.createElement(
              Text,
              { style: [styles.tableHeaderText, styles.colQuestion] },
              "Repeated Question"
            ),
            React.createElement(
              Text,
              { style: [styles.tableHeaderText, styles.colFreq] },
              "Frequency"
            )
          ),
          ...section.rows.map((row, idx) =>
            React.createElement(
              View,
              {
                key: row.id || `${section.module_number}-${idx}`,
                wrap: false,
                style: [
                  styles.row,
                  {
                    backgroundColor:
                      idx % 2 === 1 ? section.color.tint : "#ffffff",
                  },
                ],
              },
              React.createElement(
                Text,
                { style: [styles.qText, styles.colNum] },
                String(row.rank)
              ),
              React.createElement(
                View,
                { style: styles.colQuestion },
                React.createElement(
                  Text,
                  { style: styles.qText },
                  row.merged_text
                ),
                React.createElement(
                  Text,
                  { style: styles.appearedText },
                  `Appeared in: ${row.appeared_in}`
                )
              ),
              React.createElement(
                View,
                { style: styles.colFreq },
                React.createElement(
                  Text,
                  { style: [styles.freqText, { color: section.color.hex }] },
                  row.frequency_label
                )
              )
            )
          )
        )
      ),

      React.createElement(
        View,
        { style: styles.footerBox, wrap: false },
        React.createElement(
          Text,
          { style: styles.footerLine },
          "★★★ = Appeared 3+ times (very high priority) | ★★ = Appeared 2 times (important) | ★ = Appeared once (but conceptually critical)."
        ),
        React.createElement(
          Text,
          { style: styles.footerLine },
          `Sources: ${report.sourcesText || "Uploaded question papers"}`
        )
      ),

      React.createElement(Text, {
        style: styles.pageNum,
        fixed: true,
        render: ({ pageNumber, totalPages }) =>
          `Page ${pageNumber} of ${totalPages}`,
      })
    )
  );

  return await pdf(doc).toBlob();
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
