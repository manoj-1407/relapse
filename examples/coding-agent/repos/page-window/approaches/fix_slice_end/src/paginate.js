'use strict';

function paginate(items, page, pageSize) {
  const start = (page - 1) * pageSize;
  // Correct fix: the exclusive end index is start + pageSize.
  const end = start + pageSize;
  return items.slice(start, end);
}

module.exports = { paginate };
