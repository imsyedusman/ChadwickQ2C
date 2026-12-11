import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogueSearchParams, parseCatalogueQuery } from '../../lib/catalogue-query';

const parse = (query: string) => parseCatalogueQuery(new URLSearchParams(query));

test('defaults to the first page of 50 with relevance ordering', () => {
  assert.deepEqual(parse(''), { search: '', brand: '', category: '', subcategory: '', sort: null, direction: 'asc', page: 1, pageSize: 50 });
});

test('rejects unknown sort fields and clamps page numbers and sizes', () => {
  const query = parse('sort=components&direction=sideways&page=-4&pageSize=100000');
  assert.equal(query.sort, null);
  assert.equal(query.direction, 'asc');
  assert.equal(query.page, 1);
  assert.equal(query.pageSize, 200);
  assert.equal(parse('page=abc&pageSize=0').pageSize, 50);
});

test('round trips filters and leaves defaults out of the address', () => {
  const query = parse('search=%20LC1%20&brand=NHP&category=Switchboard&sort=unitPrice&direction=desc&page=3');
  assert.equal(query.search, 'LC1');
  assert.deepEqual(parseCatalogueQuery(catalogueSearchParams(query)), query);
  assert.equal(catalogueSearchParams(parse('')).toString(), '');
});
