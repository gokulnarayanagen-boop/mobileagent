import {
  isPhoneOnlyPrompt,
  isPrivateLanUrl,
  parseMeshCommand,
} from '../src/mesh/DexMesh';
import {
  parseDeviceCommand,
  parseIrCommand,
} from '../src/agent/DeviceControl';

describe('IR Blaster & Dex Mesh helpers', () => {
  test('parseIrCommand recognizes TV, AC, and Fan commands with brand defaults', () => {
    expect(parseIrCommand('turn off Samsung TV')).toEqual({
      deviceType: 'tv',
      brand: 'samsung',
      action: 'power',
    });
    expect(parseIrCommand('mute LG TV')).toEqual({
      deviceType: 'tv',
      brand: 'lg',
      action: 'mute',
    });
    expect(parseIrCommand('Sony TV volume up')).toEqual({
      deviceType: 'tv',
      brand: 'sony',
      action: 'vol_up',
    });
    expect(parseIrCommand('turn off the TV', { tvBrand: 'tcl' })).toEqual({
      deviceType: 'tv',
      brand: 'tcl',
      action: 'power',
    });
    expect(parseIrCommand('make Voltas AC cooler')).toEqual({
      deviceType: 'ac',
      brand: 'voltas',
      action: 'temp_down',
    });
    expect(parseIrCommand('turn on AC', { acBrand: 'daikin' })).toEqual({
      deviceType: 'ac',
      brand: 'daikin',
      action: 'power',
    });
    expect(parseIrCommand('turn on Atomberg fan')).toEqual({
      deviceType: 'fan',
      brand: 'atomberg',
      action: 'power',
    });
    expect(parseIrCommand('how does an IR blaster work?')).toBeNull();
  });

  test('parseDeviceCommand parses local ring_phone and IR controls', () => {
    expect(parseDeviceCommand('ring my phone')).toEqual({
      kind: 'ring_phone',
      stop: false,
    });
    expect(parseDeviceCommand('stop ringing my phone')).toEqual({
      kind: 'ring_phone',
      stop: true,
    });
    expect(parseDeviceCommand('turn off LG TV')).toEqual({
      kind: 'ir_control',
      deviceType: 'tv',
      brand: 'lg',
      action: 'power',
    });
  });

  test('isPrivateLanUrl enforces local Wi-Fi ranges and blocks public URLs', () => {
    expect(isPrivateLanUrl('http://192.168.1.25:43127')).toBe(true);
    expect(isPrivateLanUrl('http://10.0.0.12:43127')).toBe(true);
    expect(isPrivateLanUrl('http://172.16.4.9:43127')).toBe(true);
    expect(isPrivateLanUrl('http://172.31.255.1:8080')).toBe(true);
    expect(isPrivateLanUrl('http://127.0.0.1:43127')).toBe(true);
    expect(isPrivateLanUrl('http://iqoo15r.local:43127')).toBe(true);

    expect(isPrivateLanUrl('http://8.8.8.8:43127')).toBe(false);
    expect(isPrivateLanUrl('https://evil.example.com/prompt')).toBe(false);
    expect(isPrivateLanUrl('http://172.32.0.1:43127')).toBe(false);
    expect(isPrivateLanUrl('http://192.168.1.25:99999')).toBe(false);
    expect(isPrivateLanUrl('javascript:alert(1)')).toBe(false);
  });

  test('parseMeshCommand matches cross-device tablet -> phone intents', () => {
    expect(parseMeshCommand('Ring my phone')).toEqual({ kind: 'ring_peer', stop: false });
    expect(parseMeshCommand('stop ringing phone')).toEqual({ kind: 'ring_peer', stop: true });
    expect(parseMeshCommand('get clipboard from my phone')).toEqual({ kind: 'pull_clipboard' });
    expect(parseMeshCommand('send clipboard to phone')).toEqual({
      kind: 'push_clipboard',
      text: undefined,
    });
    expect(parseMeshCommand('send "meet at 5pm" to my phone')).toEqual({
      kind: 'push_clipboard',
      text: 'meet at 5pm',
    });
    expect(parseMeshCommand("check my phone's battery")).toEqual({ kind: 'peer_status' });
    expect(parseMeshCommand("turn on my phone's hotspot")).toEqual({
      kind: 'peer_hotspot',
      enabled: true,
    });
    expect(parseMeshCommand('get latest OTP from my phone')).toEqual({ kind: 'pull_otp' });
    expect(parseMeshCommand('on phone: turn off Samsung TV')).toEqual({
      kind: 'forward_prompt',
      prompt: 'turn off Samsung TV',
    });
  });

  test('isPhoneOnlyPrompt detects hardware/SIM/IR tasks vs general questions', () => {
    expect(isPhoneOnlyPrompt("what's my latest OTP")).toBe(true);
    expect(isPhoneOnlyPrompt('turn on hotspot')).toBe(true);
    expect(isPhoneOnlyPrompt('turn off Samsung TV')).toBe(true);
    expect(isPhoneOnlyPrompt('make AC cooler')).toBe(true);
    expect(isPhoneOnlyPrompt('how much did I spend on UPI this month')).toBe(true);
    expect(isPhoneOnlyPrompt('call Mom')).toBe(true);

    expect(isPhoneOnlyPrompt('explain photosynthesis in simple terms')).toBe(false);
    expect(isPhoneOnlyPrompt('what is the capital of Japan')).toBe(false);
  });
});
