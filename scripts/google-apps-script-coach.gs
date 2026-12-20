// Replace Code.gs in Apps Script with this file, then deploy a NEW VERSION
// of the EXISTING deployment to keep the same /exec URL and Script Properties.
var COACH_COLUMNS = [
  'Product name', 'Competitor store link', 'Competitor ad link',
  'Live Since', 'Reach | AdSpend', 'Country', 'Competitor Ad Page'
];

function json(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var settings = PropertiesService.getScriptProperties();
    var body = JSON.parse(e.postData.contents);
    var token = settings.getProperty('SECRET_TOKEN');
    if (!token || body.token !== token) return json({ok:false,error:'Não autorizado.'});
    if (!Array.isArray(body.products) || !body.products.length || body.products.length > 50) {
      throw new Error('Lista de produtos inválida.');
    }
    // Validate the entire selection before writing any product.
    body.products.forEach(function(p) {
      if (!p || typeof p['Product name'] !== 'string' || !p['Product name'].trim() ||
          typeof p['Competitor store link'] !== 'string' || !/^https?:\/\//i.test(p['Competitor store link'])) {
        throw new Error('Produto sem nome ou link válido.');
      }
      COACH_COLUMNS.forEach(function(column) {
        var value = p[column];
        if (value != null && typeof value !== 'string' && typeof value !== 'number') {
          throw new Error('Valor inválido: ' + column);
        }
      });
    });
    lock.waitLock(20000);
    var spreadsheet = SpreadsheetApp.openById(settings.getProperty('SPREADSHEET_ID'));
    var name = settings.getProperty('SHEET_NAME');
    var sheet = name ? spreadsheet.getSheetByName(name) : spreadsheet.getSheets()[0];
    if (!sheet) throw new Error('Separador não encontrado.');
    var range = sheet.getDataRange();
    var rows = range.getValues();
    var formulas = range.getFormulas();
    var headerRow = rows.findIndex(function(row) { return row.includes('Product name'); });
    if (headerRow < 0) throw new Error('Cabeçalhos não encontrados.');
    var indexes = COACH_COLUMNS.map(function(column) {
      var index = rows[headerRow].indexOf(column);
      // Older copies of the coach template name column G "Kolom 7".
      if (index < 0 && column === 'Country' &&
          String(rows[headerRow][6] || '').trim().toLowerCase() === 'kolom 7') index = 6;
      if (index < 0) throw new Error('Coluna em falta: ' + column);
      return index;
    });
    var normalize = function(value) {
      return String(value || '').trim().replace(/#.*$/, '').replace(/\/$/, '');
    };
    var urls = new Set(rows.slice(headerRow + 1).map(function(row) {
      return normalize(row[indexes[1]]);
    }).filter(Boolean));
    var cursor = headerRow + 1;
    var sentCount = 0;
    var skippedCount = 0;
    for (var p of body.products) {
      var url = normalize(p['Competitor store link']);
      if (urls.has(url)) { skippedCount++; continue; }
      // Check ONLY product columns. Coach dropdowns, comments and TESTED
      // checkboxes do not make an otherwise unused product row occupied.
      while (cursor < rows.length && indexes.some(function(index) {
        var value = rows[cursor][index];
        return (value != null && value !== '') || Boolean(formulas[cursor][index]);
      })) cursor++;
      if (cursor >= sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
      // Never write a whole row: Comments, Worth testing? and TESTED belong
      // to the coach. Ignore these keys even if an old server sends them.
      COACH_COLUMNS.forEach(function(column, i) {
        var value = p[column];
        if (value == null || value === '') return;
        if (typeof value === 'string' && /^[=+\-@]/.test(value)) value = "'" + value;
        var cell = sheet.getRange(cursor + 1, indexes[i] + 1);
        if (typeof value === 'string') cell.setNumberFormat('@');
        cell.setValue(value);
      });
      SpreadsheetApp.flush();
      COACH_COLUMNS.forEach(function(column, i) {
        var expected = p[column];
        if (expected == null || expected === '') return;
        var actual = sheet.getRange(cursor + 1, indexes[i] + 1).getValue();
        if (String(actual) !== String(expected)) throw new Error('Não foi possível confirmar: ' + column);
      });
      urls.add(url);
      sentCount++;
      cursor++;
    }
    return json({ok:true,sentCount:sentCount,skippedCount:skippedCount});
  } catch(error) {
    return json({ok:false,error:error.message});
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
