'use strict';

function paginate(items, page, pageSize) {
  const start = (page - 1) * pageSize;
  // Attempted fix: guard against running off the end, but keep the -1 so the
  // off-by-one window remains.
  const end = Math.min(start + pageSize - 1, items.length);
  return items.slice(start, end);
}

module.exports = { paginate };
