import { expect, test, describe } from 'vitest'
import { pickEngine, pickInstance, recordInstanceOutcome, selectInstances } from '../src/instances'

const instance = ({ success = 100, engines = ['bing'], status = 200, network = 'normal' } = {}) => ({
  network_type: network,
  http: { status_code: status },
  timing: { search: { success_percentage: success, working_engine_names: engines } },
});

describe('selectInstances', () => {
  test('keeps reliable HTTPS instances with a working ranking engine, best first', () => {
    const json = { instances: {
      'https://ok.example/': instance({ success: 90, engines: ['bing', 'mwmbl', 'wiby'] }),
      'https://best.example/': instance({ success: 100, engines: ['duckduckgo', 'google'] }),
      'https://flaky.example/': instance({ success: 60 }),
      'https://only-mwmbl.example/': instance({ engines: ['mwmbl'] }),
      'https://down.example/': instance({ status: 502 }),
      'http://plain.example/': instance(),
      'https://onion.example/': instance({ network: 'tor' }),
      'https://broken.example/': {},
    } };

    expect(selectInstances(json, 80)).toEqual([
      { url: 'https://best.example/', engines: ['google', 'duckduckgo'] },
      { url: 'https://ok.example/', engines: ['bing'] },
    ]);
  });
});

describe('pickInstance', () => {
  const instances = [{ url: 'https://a/', engines: ['bing'] }, { url: 'https://b/', engines: ['bing'] }];

  test('skips instances that are cooling down or already tried', () => {
    const health = { 'https://a/': { failures: 1, cooldownUntil: 2000 } };
    expect(pickInstance(instances, health, 1000, () => 0).url).toBe('https://b/');
    expect(pickInstance(instances, health, 3000, () => 0).url).toBe('https://a/');
    expect(pickInstance(instances, health, 1000, () => 0, ['https://b/'])).toBeNull();
  });
});

describe('pickEngine', () => {
  test('prefers Google when the instance has it', () => {
    expect(pickEngine(['bing', 'google', 'duckduckgo'], () => 0.99)).toBe('google');
    expect(pickEngine(['bing', 'duckduckgo'], () => 0.99)).toBe('duckduckgo');
  });
});

describe('recordInstanceOutcome', () => {
  const config = { INSTANCE_COOLDOWN_BASE_MS: 100, INSTANCE_COOLDOWN_MAX_MS: 250 };

  test('doubles the cooldown on each consecutive failure, up to a cap, and forgets it on success', () => {
    let health = recordInstanceOutcome({}, 'https://a/', false, 0, config);
    expect(health['https://a/']).toEqual({ failures: 1, cooldownUntil: 100 });
    health = recordInstanceOutcome(health, 'https://a/', false, 0, config);
    expect(health['https://a/']).toEqual({ failures: 2, cooldownUntil: 200 });
    health = recordInstanceOutcome(health, 'https://a/', false, 0, config);
    expect(health['https://a/']).toEqual({ failures: 3, cooldownUntil: 250 });
    expect(recordInstanceOutcome(health, 'https://a/', true, 0, config)).toEqual({});
  });
});
