'use strict';

function paginate(items, page, pageSize) {
  // Attempted fix: assume callers pass zero-based page numbers.
  const start = page * pageSize;
  const end = start + pageSize;
  return items.slice(start, end);
}

module.exports = { paginate };
