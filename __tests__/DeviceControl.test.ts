import { stripWakePrefix } from '../src/agent/AgentOrchestrator';
import {
  formatAutoRotateReply,
  formatBankingModeReply,
  formatBluetoothReply,
  formatDndReply,
  formatHotspotReply,
  formatMediaReply,
  formatRingerReply,
  formatWifiReply,
  parseDeviceCommand,
  parseHotspotRequest,
} from '../src/agent/DeviceControl';

describe('DeviceControl - Hotspot', () => {
  test('parses turn on hotspot phrasings', () => {
    expect(parseHotspotRequest('turn on hotspot')).toEqual({ action: 'on' });
    expect(parseHotspotRequest('can you turn on mobile hotspot?')).toEqual({
      action: 'on',
    });
    expect(parseHotspotRequest('hotspot on')).toEqual({ action: 'on' });
    expect(parseHotspotRequest('enable personal hotspot')).toEqual({
      action: 'on',
    });
    expect(parseHotspotRequest('share my wi-fi hotspot')).toEqual({
      action: 'on',
    });
  });

  test('parses turn off hotspot phrasings', () => {
    expect(parseHotspotRequest('switch off my wifi hotspot')).toEqual({
      action: 'off',
    });
    expect(parseHotspotRequest('disable hotspot')).toEqual({ action: 'off' });
    expect(parseHotspotRequest('turn off hotspot on my phone')).toEqual({
      action: 'off',
    });
    expect(parseHotspotRequest('hotspot off')).toEqual({ action: 'off' });
  });

  test('parses open hotspot settings phrasings', () => {
    expect(parseHotspotRequest('open hotspot settings')).toEqual({
      action: 'open',
    });
    expect(parseHotspotRequest('show tethering settings')).toEqual({
      action: 'open',
    });
    expect(parseHotspotRequest('hotspot settings')).toEqual({ action: 'open' });
  });

  test('ignores informational hotspot questions', () => {
    expect(parseHotspotRequest('what is a mobile hotspot?')).toBeNull();
    expect(parseHotspotRequest('how to change hotspot password')).toBeNull();
    expect(parseHotspotRequest('why is my hotspot slow?')).toBeNull();
    expect(parseHotspotRequest('turn on bluetooth')).toBeNull();
  });

  test('formats hotspot outcomes clearly', () => {
    expect(
      formatHotspotReply({
        enabled: true,
        toggled: true,
        opened: false,
        already: false,
        method: 'quick_settings',
      }),
    ).toBe('✓ Turned on Mobile Hotspot.');

    expect(
      formatHotspotReply({
        enabled: false,
        toggled: true,
        opened: true,
        already: true,
        method: 'settings',
      }),
    ).toBe('Mobile hotspot is already off.');

    expect(
      formatHotspotReply({
        enabled: false,
        toggled: false,
        opened: true,
        already: false,
        method: 'settings',
        needsAccessibility: true,
      }),
    ).toContain('Screen reader & taps');

    expect(
      formatHotspotReply({
        enabled: true,
        toggled: false,
        opened: true,
        already: false,
        method: 'settings',
        needsAccessibility: false,
      }),
    ).toBe('Opened Hotspot settings — tap the switch to turn it on.');
  });
});

describe('DeviceControl - All Direct Phone Commands', () => {
  test('parses Silent, Vibrate, and Ring mode commands', () => {
    expect(parseDeviceCommand('turn off silent mode')).toEqual({
      kind: 'ringer',
      mode: 'normal',
    });
    expect(parseDeviceCommand('disable silent mode')).toEqual({
      kind: 'ringer',
      mode: 'normal',
    });
    expect(parseDeviceCommand('unmute phone')).toEqual({
      kind: 'ringer',
      mode: 'normal',
    });
    expect(parseDeviceCommand('put phone on vibrate')).toEqual({
      kind: 'ringer',
      mode: 'vibrate',
    });
    expect(parseDeviceCommand('turn on silent mode')).toEqual({
      kind: 'ringer',
      mode: 'silent',
    });
    expect(parseDeviceCommand('mute phone')).toEqual({
      kind: 'ringer',
      mode: 'silent',
    });
  });

  test('parses Do Not Disturb commands', () => {
    expect(parseDeviceCommand('turn on do not disturb')).toEqual({
      kind: 'dnd',
      enabled: true,
    });
    expect(parseDeviceCommand('disable dnd')).toEqual({
      kind: 'dnd',
      enabled: false,
    });
    expect(parseDeviceCommand('dnd off')).toEqual({
      kind: 'dnd',
      enabled: false,
    });
  });

  test('parses Auto-rotate, Flashlight, Volume, and Brightness commands', () => {
    expect(parseDeviceCommand('turn on auto rotate')).toEqual({
      kind: 'auto_rotate',
      enabled: true,
    });
    expect(parseDeviceCommand('lock screen rotation')).toEqual({
      kind: 'auto_rotate',
      enabled: false,
    });
    expect(parseDeviceCommand('turn on flashlight')).toEqual({
      kind: 'flashlight',
      enabled: true,
    });
    expect(parseDeviceCommand('torch off')).toEqual({
      kind: 'flashlight',
      enabled: false,
    });
    expect(parseDeviceCommand('set ring volume to 80%')).toEqual({
      kind: 'volume',
      stream: 'ring',
      percent: 80,
    });
    expect(parseDeviceCommand('set volume to 40')).toEqual({
      kind: 'volume',
      stream: 'media',
      percent: 40,
    });
    expect(parseDeviceCommand('set brightness to 70%')).toEqual({
      kind: 'brightness',
      percent: 70,
    });
    expect(parseDeviceCommand('dim the screen')).toEqual({
      kind: 'brightness',
      percent: 15,
    });
    // Without an explicit level, let the Phone Controls card handle it
    expect(parseDeviceCommand('check battery and volume controls')).toBeNull();
  });

  test('parses Media, Wi-Fi, Mobile Data, Bluetooth, Settings, and Banking mode', () => {
    expect(parseDeviceCommand('pause music')).toEqual({
      kind: 'media',
      action: 'pause',
    });
    expect(parseDeviceCommand('next song')).toEqual({
      kind: 'media',
      action: 'next',
    });
    expect(parseDeviceCommand('previous track')).toEqual({
      kind: 'media',
      action: 'previous',
    });
    expect(parseDeviceCommand('turn on wifi')).toEqual({
      kind: 'wifi',
      enabled: true,
      label: 'Wi-Fi',
    });
    expect(parseDeviceCommand('turn off mobile data')).toEqual({
      kind: 'wifi',
      enabled: false,
      label: 'Mobile data',
    });
    expect(parseDeviceCommand('turn on bluetooth')).toEqual({
      kind: 'bluetooth',
      enabled: true,
    });
    expect(parseDeviceCommand('turn off bluetooth')).toEqual({
      kind: 'bluetooth',
      enabled: false,
    });
    expect(parseDeviceCommand('turn on airplane mode')).toEqual({
      kind: 'open_setting',
      target: 'airplane_mode',
      label: 'Airplane mode',
      desired: 'on',
    });
    expect(parseDeviceCommand('open display settings')).toEqual({
      kind: 'open_setting',
      target: 'display',
      label: 'Display',
    });
    expect(parseDeviceCommand('banking mode')).toEqual({
      kind: 'banking_mode',
    });
    expect(parseDeviceCommand('pause screen reader')).toEqual({
      kind: 'banking_mode',
    });
    expect(parseDeviceCommand('what song is playing')).toEqual({
      kind: 'now_playing',
    });
    expect(parseDeviceCommand('skip forward 30 seconds')).toEqual({
      kind: 'seek_media',
      offsetSeconds: 30,
    });
    expect(parseDeviceCommand('play A R Rahman on Spotify')).toEqual({
      kind: 'play_query',
      query: 'A R Rahman',
      app: 'spotify',
    });
    expect(parseDeviceCommand('navigate to Chennai Airport')).toEqual({
      kind: 'navigate',
      destination: 'Chennai Airport',
      mode: 'drive',
    });
    expect(parseDeviceCommand('find coffee shops near me')).toEqual({
      kind: 'maps_search',
      query: 'coffee shops near me',
    });
    expect(parseDeviceCommand('show my alarms')).toEqual({
      kind: 'clock',
      target: 'alarms',
    });
    expect(parseDeviceCommand('clear notifications from Swiggy')).toEqual({
      kind: 'dismiss_notifs',
      appFilter: 'Swiggy',
    });
  });

  test('rejects informational questions', () => {
    expect(parseDeviceCommand('what is silent mode?')).toBeNull();
    expect(parseDeviceCommand('how does do not disturb work?')).toBeNull();
    expect(parseDeviceCommand('what is my wifi password')).toBeNull();
  });

  test('strips wake-word prefixes without mangling bare Dex queries', () => {
    expect(parseDeviceCommand('Hey Dex, turn on flashlight')).toEqual({
      kind: 'flashlight',
      enabled: true,
    });
    expect(parseDeviceCommand('Dex, navigate to Chennai')).toEqual({
      kind: 'navigate',
      destination: 'Chennai',
      mode: 'drive',
    });
    expect(parseDeviceCommand('OK Dex, ring my phone')).toEqual({
      kind: 'ring_phone',
      stop: false,
    });
    expect(stripWakePrefix('Hey Dex, what time is it')).toBe('what time is it');
    expect(stripWakePrefix('Dex Mesh status')).toBe('Dex Mesh status');
  });

  test('formats all reply types clearly', () => {
    expect(
      formatRingerReply({ mode: 'normal', applied: true, needsDndAccess: false }),
    ).toBe('✓ Sound mode set to Ring (Silent mode off).');
    expect(
      formatRingerReply({ mode: 'normal', applied: false, needsDndAccess: true }),
    ).toContain('Do Not Disturb access');
    expect(
      formatDndReply({ enabled: true, applied: true, needsDndAccess: false }),
    ).toBe('✓ Turned on Do Not Disturb.');
    expect(
      formatAutoRotateReply({ enabled: false, applied: true }),
    ).toBe('✓ Turned off Auto-rotate.');
    expect(
      formatAutoRotateReply({
        enabled: true,
        applied: false,
        needsWriteSettings: true,
      }),
    ).toContain('Modify system settings');
    expect(formatMediaReply({ action: 'pause', ok: true })).toBe(
      '✓ Paused playback.',
    );
    expect(
      formatWifiReply({ opened: true, mode: 'panel' }, true, 'Wi-Fi'),
    ).toContain('Internet panel');
    expect(
      formatBluetoothReply({ enabled: true, mode: 'prompt' }),
    ).toContain('Allow');
    expect(
      formatBluetoothReply({ enabled: true, mode: 'settings', toggled: true }),
    ).toBe('✓ Turned on Bluetooth.');
    expect(
      formatBluetoothReply({ enabled: false, mode: 'settings', toggled: true, already: true }),
    ).toBe('Bluetooth is already off.');
    expect(
      formatBankingModeReply({ disabled: true, wasEnabled: true }),
    ).toContain('banking apps');
  });
});
