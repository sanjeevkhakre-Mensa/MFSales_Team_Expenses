const ExcelJS = require('exceljs');

// Streams a workbook straight to the HTTP response — never written to disk. For on-demand
// exports that don't need to be retained as a GeneratedFile record (see excelExportService.js
// for the one export that IS a persisted business document).
async function sendAsExcel(res, sheetName, rows, columns) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  if (columns) {
    sheet.columns = columns;
  } else if (rows.length) {
    sheet.columns = Object.keys(rows[0]).map((key) => ({ header: key, key, width: 18 }));
  }
  sheet.getRow(1).font = { bold: true };
  rows.forEach((r) => sheet.addRow(r));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${sheetName}.xlsx"`);
  await workbook.xlsx.write(res);
  res.end();
}

module.exports = { sendAsExcel };
