import {
  applyPeerSeen,
  asksConnectedDevices,
  namesMissingTablet,
  parseLinkedCommand,
} from '../src/mesh/LinkedDevices';
import type { LinkedDevice, MeshPeerSeenEvent } from '../src/mesh/DexMesh';

const tab: LinkedDevice = {
  id: 'abcdef0123456789',
  name: 'Study (A9+)',
  url: 'http://10.1.1.20:43127',
  control: true,
};
const seen: MeshPeerSeenEvent = {
  deviceId: tab.id,
  deviceName: tab.name,
  address: '10.1.1.20',
  port: 43127,
  control: true,
  token: 'secret',
  gone: false,
};
const cmd = (p: string, devices = [tab]) => parseLinkedCommand(p, devices)?.command;

describe('devices paired with this phone', () => {
  test('an announcement adds, updates and removes a device', () => {
    const one = applyPeerSeen([], seen);
    expect(one).toEqual([tab]);
    expect(applyPeerSeen(one, seen)).toBe(one);
    expect(applyPeerSeen(one, { ...seen, address: '10.1.1.21' })[0].url).toBe(
      'http://10.1.1.21:43127',
    );
    expect(applyPeerSeen(one, { ...seen, control: false })[0]).toMatchObject({
      control: false,
      url: '',
    });
    expect(applyPeerSeen(one, { ...seen, gone: true })).toEqual([]);
  });

  test('never stores the token, a public address or a bad id', () => {
    expect(JSON.stringify(applyPeerSeen([], seen))).not.toContain('secret');
    expect(applyPeerSeen([], { ...seen, address: '8.8.8.8' })[0].control).toBe(false);
    expect(applyPeerSeen([], { ...seen, deviceId: '../x' })).toEqual([]);
  });

  test('commands that name the tablet go to it', () => {
    expect(cmd('Ring my tablet')).toEqual({ kind: 'ring_peer', stop: false });
    expect(cmd('stop ringing my tablet')).toEqual({ kind: 'ring_peer', stop: true });
    expect(cmd("Check my tablet's battery")).toEqual({ kind: 'peer_status' });
    expect(cmd('Send clipboard to my tab')).toEqual({ kind: 'push_clipboard', text: undefined });
    expect(cmd('Get clipboard from Study (A9+)')).toEqual({ kind: 'pull_clipboard' });
    expect(cmd('Open YouTube on Study (A9+)')?.kind).toBe('forward_prompt');
    expect(cmd("Check Study (A9+)'s battery")).toEqual({ kind: 'peer_status' });
    expect(cmd('Open YouTube on my tablet.')).toEqual({
      kind: 'forward_prompt',
      prompt: 'Open YouTube',
    });
    expect(cmd('on my tablet turn on flashlight')).toEqual({
      kind: 'forward_prompt',
      prompt: 'turn on flashlight',
    });
    expect(cmd('on tablet: what time is it')).toEqual({
      kind: 'forward_prompt',
      prompt: 'what time is it',
    });
  });

  test('spoken ways of opening an app there', () => {
    for (const p of [
      'can you open brave in my tab',
      'open brave on my tap',
      'Hey Dex open brave on my tablet please',
      'in my tab open brave',
    ]) {
      expect(cmd(p)).toMatchObject({ kind: 'forward_prompt' });
    }
    expect(cmd('turn on the tap')).toBeUndefined();
    expect(cmd('turn on the tablet')).toBeUndefined();
    expect(cmd('pause on my tablet')).toEqual({ kind: 'forward_prompt', prompt: 'pause' });
  });

  test('everyday ways of asking about the tablet', () => {
    for (const p of [
      'Can you tell me what is the battery percentage in my tab.',
      'how much charge does my tablet have?',
      'what is my tablet battery',
      'tablet battery',
    ]) {
      expect(cmd(p)).toEqual({ kind: 'peer_status' });
    }
    for (const p of [
      "why does my tablet's battery drain fast",
      'how to improve tablet battery life',
      'what is my battery percentage',
      'what is a table battery',
    ]) {
      expect(cmd(p)).toBeUndefined();
    }
  });

  test('asking which devices are connected', () => {
    for (const p of [
      'check my another device connected device',
      'show connected devices',
      'which devices are connected?',
      'is my tablet connected?',
    ]) {
      expect(asksConnectedDevices(p)).toBe(true);
    }
    for (const p of [
      'show connected bluetooth devices',
      'how to connect my tablet',
      'what is a connected graph',
    ]) {
      expect(asksConnectedDevices(p)).toBe(false);
    }
  });

  test('says so when no tablet is paired', () => {
    expect(namesMissingTablet('open YouTube on my tablet', [])).toBe(true);
    expect(namesMissingTablet('battery percentage in my tab', [])).toBe(true);
    expect(namesMissingTablet('open YouTube', [])).toBe(false);
    expect(namesMissingTablet('ring my tablet', [tab])).toBe(false);
  });

  test("the phone's own tasks and plain questions stay on the phone", () => {
    for (const p of [
      'get my latest OTP',
      'call Mom',
      'turn on hotspot',
      'open YouTube',
      'ring my phone',
      'best apps on my tablet',
      'how do I take a tablet',
      'close the tab',
    ]) {
      expect(cmd(p)).toBeUndefined();
    }
    expect(cmd('ring my tablet', [])).toBeUndefined();
  });
});
