import { describe, expect, it } from 'vitest';
import { INSTALL_STEPS, platformOf } from './Install';

describe('install instructions', () => {
  it('tells an iPhone, an iPad, an Android phone and a desktop apart', () => {
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1', 5)).toBe('ios');
    // iPadOS reports itself as a Mac; the touch screen gives it away.
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5)).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0)).toBe('desktop');
    expect(platformOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131.0 Mobile Safari/537.36', 5)).toBe('android');
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36', 0)).toBe('desktop');
  });

  it('has steps for each, naming the menu item to look for', () => {
    expect(INSTALL_STEPS.ios.join(' ')).toContain('Add to Home Screen');
    expect(INSTALL_STEPS.android.join(' ')).toContain('Add to Home screen');
    expect(INSTALL_STEPS.desktop.join(' ')).toContain('Install StrongLog');
  });
});
