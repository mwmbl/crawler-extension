import { expect, test, describe } from 'vitest'
import { addSuggestions, pickSuggestQuery, takeQuery } from '../src/queries'

const config = { QUERY_POOL_MAX: 3, TERMS_MAX: 4 };

describe('addSuggestions', () => {
  test('adds new suggestions to the pool and their words to the terms, skipping searched queries', () => {
    const result = addSuggestions(
      { pool: ['rust'], terms: ['rust'], searchedQueries: ['rust book'] },
      ['rust book', 'Rust Lang ', 'rust'],
      { QUERY_POOL_MAX: 10, TERMS_MAX: 10 },
    );
    expect(result.pool).toEqual(['rust', 'Rust Lang']);
    expect(result.terms).toEqual(['rust', 'book', 'lang']);
  });

  test('keeps the pool and terms bounded', () => {
    const result = addSuggestions({ pool: [], terms: [], searchedQueries: [] }, ['a b c', 'dd ee ff', 'gg hh', 'ii'], config, () => 0);
    expect(result.pool).toHaveLength(3);
    expect(result.terms).toHaveLength(4);
  });
});

describe('takeQuery', () => {
  test('removes the chosen query from the pool', () => {
    expect(takeQuery(['a', 'b', 'c'], () => 0.5)).toEqual({ query: 'b', pool: ['a', 'c'] });
  });
});

describe('pickSuggestQuery', () => {
  test('uses the whole term or its first two letters', () => {
    expect(pickSuggestQuery(['wikipedia'], () => 0.1)).toEqual({ term: 'wikipedia', query: 'wikipedia' });
    expect(pickSuggestQuery(['wikipedia'], () => 0.9)).toEqual({ term: 'wikipedia', query: 'wi' });
  });
});
