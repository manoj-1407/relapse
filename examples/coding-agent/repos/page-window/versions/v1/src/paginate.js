'use strict';

function paginate(items, page, pageSize) {
  const start = (page - 1) * pageSize;
  // BUG: `slice` treats `end` as exclusive, so subtracting one drops the last
  // item of every page (and truncates the final partial page entirely).
  const end = start + pageSize - 1;
  return items.slice(start, end);
}

module.exports = { paginate };
