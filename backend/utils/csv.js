const formulaPrefix = /^[\u0000-\u0020]*[=+\-@]/;

const escapeCsvCell = (value) => {
  if (value === null || value === undefined) return '';

  let cell = String(value);
  if (typeof value === 'string' && formulaPrefix.test(cell)) {
    cell = `'${cell}`;
  }

  if (/[",\r\n]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
};

module.exports = { escapeCsvCell };
