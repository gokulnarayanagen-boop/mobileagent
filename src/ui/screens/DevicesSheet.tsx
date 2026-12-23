import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  BatteryCharging,
  Check,
  Clipboard,
  Copy,
  Laptop,
  MonitorSmartphone,
  Radio,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Tablet,
  Tv,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react-native';
import {
  DexMesh,
  generateMeshToken,
  generatePairPin,
  isPrivateLanUrl,
  type LinkedDevice,
  type MeshOffloadMode,
  type MeshPeer,
  type MeshSettings,
} from '../../mesh/DexMesh';
import {
  announceToPeer,
  checkLinked,
  getPeerState,
  isLinkedOnline,
  revokeHostAccess,
  subscribeLinkedSeen,
} from '../../mesh/LinkedDevices';
import { DeviceAgent } from '../../native/DeviceAgent';
import {
  NetSecrets,
  SECRET_MESH_CLIENT_TOKEN,
  SECRET_MESH_HOST_TOKEN,
} from '../../native/NetSecrets';
import { colors } from '../theme';
import {
  BottomSheet,
  ListGroup,
  ListRow,
  Section,
  SmallButton,
  StatusPill,
} from '../components/Sheet';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { Text, TextInput } from '../Text';

interface DevicesSheetProps {
  visible: boolean;
  mesh: MeshSettings;
  onChangeMesh: (next: Partial<MeshSettings>) => void;
  onRunPrompt?: (prompt: string) => void;
  /** Opens the linked device's screen here, to see and touch. */
  onShowDevice?: (id: string) => void;
  onClose: () => void;
}

const DEFAULT_PORT = 43127;

const OFFLOAD_OPTIONS: Array<{
  id: MeshOffloadMode;
  label: string;
  hint: string;
}> = [
  { id: 'phone_only', label: 'Phone tasks', hint: 'OTP, SMS, hotspot, calls & IR on phone' },
  { id: 'smart_auto', label: 'Smart auto', hint: 'Also offload AI questions if tablet has no model' },
  { id: 'always_phone', label: 'Always phone', hint: 'Send general prompts to your paired phone' },
  { id: 'off', label: 'Off', hint: 'Only manual "on phone:" commands' },
];

const TV_BRANDS = ['samsung', 'lg', 'sony', 'tcl', 'hisense', 'xiaomi'];
const AC_BRANDS = ['lg', 'voltas', 'daikin', 'bluestar', 'carrier', 'samsung'];

export const DevicesSheet: React.FC<DevicesSheetProps> = ({
  visible,
  mesh,
  onChangeMesh,
  onRunPrompt,
  onShowDevice,
  onClose,
}) => {
  const [localIp, setLocalIp] = useState('');
  const [deviceModel, setDeviceModel] = useState('Android');
  const [hasIr, setHasIr] = useState(false);
  const [canOpenBehind, setCanOpenBehind] = useState(true);
  const [canShowScreen, setCanShowScreen] = useState(true);
  const [copied, setCopied] = useState(false);
  const [hostRunning, setHostRunning] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [peers, setPeers] = useState<MeshPeer[]>([]);
  const [manualUrl, setManualUrl] = useState(mesh.pairedPeerUrl || '');
  const [pairPinInput, setPairPinInput] = useState('');
  const [pairing, setPairing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const linked = mesh.linkedDevices ?? [];
  const linkedRef = useRef(linked);
  linkedRef.current = linked;
  // Connected devices come and go while this is open.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!visible) return;
    const bump = () => {
      setTick(t => t + 1);
    };
    const check = () => {
      bump();
      checkLinked(linkedRef.current);
    };
    check();
    const unsub = subscribeLinkedSeen(bump);
    const timer = setInterval(check, 10_000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [visible]);

  const myName = mesh.deviceName?.trim() || deviceModel;
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const saveName = async () => {
    const next = nameDraft?.trim();
    setNameDraft(null);
    if (!next || next === myName) return;
    onChangeMesh({ deviceName: next });
    // Already visible to others: show the new name there too.
    const token = await NetSecrets.getSecret(SECRET_MESH_HOST_TOKEN).catch(() => null);
    if (hostRunning && token && mesh.hostPin) {
      DexMesh.startHost(mesh.hostPort || DEFAULT_PORT, next, mesh.hostPin, token).catch(() => undefined);
    }
  };

  const refresh = useCallback(async () => {
    const info = await DexMesh.getLocalNetworkInfo().catch(() => ({
      ip: '',
      deviceName: 'Android',
      hostRunning: false,
      hostPort: 0,
    }));
    setLocalIp(info.ip);
    setDeviceModel(info.deviceName);
    setHostRunning(info.hostRunning);
    const ir = await DeviceAgent.hasIrBlaster().catch(() => ({
      hasEmitter: false,
      supportedTvBrands: [],
      supportedAcBrands: [],
    }));
    setHasIr(ir.hasEmitter);
    const can = await DeviceAgent.getPermissionStatus().catch(() => null);
    setCanOpenBehind(Boolean(can?.overlay));
    setCanShowScreen(Boolean(can?.accessibility));
  }, []);

  useEffect(() => {
    if (!visible) return;
    setStatusMessage(null);
    setManualUrl(mesh.pairedPeerUrl || '');
    refresh();
    // Back from Android's settings page.
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [mesh.pairedPeerUrl, refresh, visible]);

  const handleToggleHost = async (enabled: boolean) => {
    setStatusMessage(null);
    if (!enabled) {
      await DexMesh.stopHost().catch(() => false);
      setHostRunning(false);
      onChangeMesh({ hostEnabled: false });
      return;
    }
    const pin = mesh.hostPin || generatePairPin();
    const port = mesh.hostPort || DEFAULT_PORT;
    let token = (await NetSecrets.getSecret(SECRET_MESH_HOST_TOKEN).catch(() => null)) || '';
    if (!token) {
      token = generateMeshToken();
      await NetSecrets.setSecret(SECRET_MESH_HOST_TOKEN, token).catch(() => false);
    }
    try {
      const started = await DexMesh.startHost(port, myName, pin, token);
      setLocalIp(started.ip);
      setHostRunning(started.running);
      onChangeMesh({ hostEnabled: true, hostPort: started.port || port, hostPin: pin });
      setStatusMessage(
        started.ip
          ? `Host ready on http://${started.ip}:${started.port}`
          : 'Host started — connect both devices to the same Wi-Fi, or the tablet to this phone’s hotspot.',
      );
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : 'Could not start host.');
    }
  };

  const handleRotatePin = async () => {
    const pin = generatePairPin();
    onChangeMesh({ hostPin: pin });
    if (hostRunning || mesh.hostEnabled) {
      const port = mesh.hostPort || DEFAULT_PORT;
      const token =
        (await NetSecrets.getSecret(SECRET_MESH_HOST_TOKEN).catch(() => null)) ||
        generateMeshToken();
      await NetSecrets.setSecret(SECRET_MESH_HOST_TOKEN, token).catch(() => false);
      try {
        const started = await DexMesh.startHost(port, myName, pin, token);
        setHostRunning(started.running);
        setLocalIp(started.ip);
      } catch {
        // Ignore restart failure
      }
    }
  };

  const handleScan = async () => {
    setScanning(true);
    setStatusMessage(null);
    try {
      const [named, hotspot] = await Promise.all([
        DexMesh.discoverPeers(3500).catch(() => []),
        DexMesh.findHotspotHost(DEFAULT_PORT).catch(() => null),
      ]);
      const found =
        hotspot && !named.some(p => p.url === hotspot.url) ? [hotspot, ...named] : named;
      setPeers(found);
      if (found.length === 0) {
        setStatusMessage(
          'Your phone wasn’t found. Open Dex on it, turn on Host mode in Devices, then scan again or type the address shown there.',
        );
      } else if (found[0]?.url) {
        setManualUrl(found[0].url);
      }
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : 'Wi-Fi scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handlePair = async () => {
    const url = manualUrl.trim().replace(/\/+$/, '');
    const pin = pairPinInput.trim();
    if (!isPrivateLanUrl(url)) {
      setStatusMessage('Enter a valid local Wi-Fi URL (such as http://192.168.1.25:43127).');
      return;
    }
    if (pin.length < 4) {
      setStatusMessage('Enter the 6-digit PIN shown on your host phone.');
      return;
    }
    setPairing(true);
    setStatusMessage(null);
    try {
      const res = await DexMesh.pairWithPeer(url, pin, myName);
      await NetSecrets.setSecret(SECRET_MESH_CLIENT_TOKEN, res.token);
      onChangeMesh({
        pairedPeerName: res.deviceName || res.model || 'Phone',
        pairedPeerUrl: url,
        pairedPeerHasIr: res.hasIr,
        deviceId: mesh.deviceId || generateMeshToken().slice(0, 16),
      });
      setPairPinInput('');
      setStatusMessage(`✓ Paired with ${res.deviceName} (${url}).`);
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : 'Pairing failed.');
    } finally {
      setPairing(false);
    }
  };

  const handleAllowControl = async (allow: boolean) => {
    setStatusMessage(null);
    if (allow) {
      // The phone reaches this device the same way: through Host mode.
      onChangeMesh({
        allowPeerControl: true,
        hostEnabled: true,
        hostPin: mesh.hostPin || generatePairPin(),
      });
      return;
    }
    if (linked.length > 0) {
      onChangeMesh({ allowPeerControl: false });
      return;
    }
    await revokeHostAccess(mesh);
    setHostRunning(false);
    onChangeMesh({ allowPeerControl: false, hostEnabled: false });
  };

  const handleRemoveLinked = async (device: LinkedDevice) => {
    await revokeHostAccess(mesh);
    onChangeMesh({ linkedDevices: [] });
    if (mesh.hostEnabled && mesh.hostPin) {
      const token = generateMeshToken();
      await NetSecrets.setSecret(SECRET_MESH_HOST_TOKEN, token).catch(() => undefined);
      const started = await DexMesh.startHost(
        mesh.hostPort || DEFAULT_PORT,
        myName,
        mesh.hostPin,
        token,
      ).catch(() => null);
      setHostRunning(Boolean(started?.running));
    }
    setStatusMessage(
      linked.length > 1
        ? `Removed ${device.name}. Your other devices need to pair again too.`
        : `Removed ${device.name}. It can't reach this device until it pairs again.`,
    );
  };

  const handleDisconnect = async () => {
    const token = await NetSecrets.getSecret(SECRET_MESH_CLIENT_TOKEN).catch(() => null);
    // Best effort: the phone may be off or away.
    // Forget the token first, so no later check-in adds this device back.
    await NetSecrets.deleteSecret(SECRET_MESH_CLIENT_TOKEN).catch(() => false);
    if (token) announceToPeer(mesh, token, true).catch(() => false);
    if (mesh.allowPeerControl) await handleAllowControl(false);
    onChangeMesh({
      pairedPeerName: '',
      pairedPeerUrl: '',
      pairedPeerHasIr: false,
    });
    setStatusMessage('Disconnected from paired phone.');
  };

  const linkedStatus = (d: LinkedDevice) =>
    !isLinkedOnline(d.id)
      ? 'Not connected. Open Dex on it.'
      : d.control
        ? `Connected. Try “open YouTube on ${linked.length > 1 ? d.name : 'my tablet'}”.`
        : 'Connected. To control it, allow that in Devices on it.';
  const peerState = getPeerState();

  const triggerPrompt = (prompt: string) => {
    onClose();
    onRunPrompt?.(prompt);
  };

  const hostUrl =
    localIp && (hostRunning || mesh.hostEnabled)
      ? `http://${localIp}:${mesh.hostPort || DEFAULT_PORT}`
      : localIp
        ? `Wi-Fi IP: ${localIp}`
        : 'Connect to Wi-Fi or turn on your hotspot';

  const hostOn = !!localIp && (hostRunning || mesh.hostEnabled);
  const copyAddress = async () => {
    const ok = await DeviceAgent.setClipboard(hostUrl).catch(() => false);
    if (!ok) {
      setStatusMessage('Couldn’t copy. Try again.');
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Paired devices (Dex Mesh)"
      subtitle="A private link between your phone and tablet, over Wi-Fi or your phone’s hotspot">
      <Section label="THIS DEVICE — HOST MODE">
        <Text style={styles.subHeader}>Name of this device</Text>
        <TextInput
          style={styles.input}
          value={nameDraft ?? myName}
          onChangeText={setNameDraft}
          onBlur={saveName}
          onSubmitEditing={saveName}
          maxLength={24}
          returnKeyType="done"
          autoCapitalize="words"
          accessibilityLabel="Name of this device"
          selectionColor={colors.accentBright}
          cursorColor={colors.accentBright}
        />
        <ListGroup>
          <ListRow
            icon={Smartphone}
            tint="blue"
            title="Host mode"
            subtitle={hostOn ? 'On. Other devices can connect now.' : hostUrl}
            right={
              <ToggleSwitch
                accessibilityLabel="Host mode"
                value={mesh.hostEnabled || hostRunning}
                onValueChange={handleToggleHost}
              />
            }
          />
          {hostOn ? (
            <ListRow
              icon={Wifi}
              tint="teal"
              title="Address"
              subtitle={hostUrl}
              right={
                <SmallButton
                  label={copied ? 'Copied' : 'Copy'}
                  icon={copied ? Check : Copy}
                  accessibilityLabel="Copy this device’s address"
                  onPress={copyAddress}
                />
              }
            />
          ) : null}
          <ListRow
            icon={Shield}
            tint="amber"
            title={`Pairing PIN: ${mesh.hostPin || 'Tap New'}`}
            subtitle={
              hostOn
                ? 'Enter this on the other device to pair'
                : 'Turn on Host mode on your phone so your tablet can pair'
            }
            right={
              <SmallButton
                label="New PIN"
                icon={RefreshCw}
                onPress={handleRotatePin}
              />
            }
          />
          <ListRow
            icon={Radio}
            tint={hasIr ? 'green' : 'teal'}
            title="Built-in IR Blaster"
            subtitle={
              hasIr
                ? 'Hardware IR emitter ready for TV, AC & fan control'
                : 'No IR hardware on this device — can relay via paired phone'
            }
            right={
              <StatusPill
                label={hasIr ? 'Ready' : 'None'}
                tone={hasIr ? 'success' : 'muted'}
                icon={hasIr ? Check : undefined}
              />
            }
          />
        </ListGroup>
      </Section>

      {linked.length > 0 ? (
        <Section label="CONNECTED TO THIS DEVICE">
          {linked.map(d => {
            const who = linked.length > 1 ? d.name : 'my tablet';
            return (
              <React.Fragment key={d.id}>
                <ListGroup>
                  <ListRow
                    icon={Tablet}
                    tint={isLinkedOnline(d.id) ? 'green' : 'amber'}
                    title={d.name}
                    subtitle={linkedStatus(d)}
                    right={<SmallButton label="Remove" onPress={() => handleRemoveLinked(d)} />}
                  />
                </ListGroup>
                {d.control && onRunPrompt ? (
                  <View style={styles.quickWrap}>
                    {onShowDevice ? <SmallButton label="Control screen" icon={MonitorSmartphone} tone="accent" onPress={() => onShowDevice(d.id)} /> : null}
                    <SmallButton
                      label="Ring"
                      icon={Volume2}
                      onPress={() => triggerPrompt(`Ring ${who}`)}
                    />
                    <SmallButton
                      label="Battery"
                      icon={BatteryCharging}
                      onPress={() => triggerPrompt(`Check ${who}'s battery`)}
                    />
                    <SmallButton
                      label="Send Clipboard"
                      icon={Clipboard}
                      onPress={() => triggerPrompt(`Send clipboard to ${who}`)}
                    />
                    <SmallButton
                      label="Get Clipboard"
                      icon={Clipboard}
                      onPress={() => triggerPrompt(`Get clipboard from ${who}`)}
                    />
                  </View>
                ) : null}
              </React.Fragment>
            );
          })}
        </Section>
      ) : null}

      <Section label="PAIRED PHONE — CONNECT FROM TABLET">
        {mesh.pairedPeerUrl ? (
          <ListGroup>
            <ListRow
              icon={Laptop}
              tint="green"
              title={mesh.pairedPeerName || 'Paired Phone'}
              subtitle={
                peerState === 'removed'
                  ? 'This device was removed there. Pair again with the PIN.'
                  : peerState === 'unreachable'
                    ? 'Can’t reach it. Check Host mode and Wi-Fi.'
                    : `${peerState === 'connected' ? 'Connected · ' : ''}${mesh.pairedPeerUrl}`
              }
              right={<SmallButton label="Unpair" onPress={handleDisconnect} />}
            />
            <ListRow
              icon={Shield}
              tint="teal"
              title="Let your phone control this device"
              subtitle="It can see and touch this screen, open apps, change settings, ring it, use the clipboard and get files you ask for."
              right={
                <ToggleSwitch
                  accessibilityLabel="Let your phone control this device"
                  value={Boolean(mesh.allowPeerControl)}
                  onValueChange={handleAllowControl}
                />
              }
            />
            {mesh.allowPeerControl && !canShowScreen ? (
              <ListRow
                icon={MonitorSmartphone}
                tint="amber"
                title="Show and touch this screen"
                subtitle="Turn on Dex in Accessibility, so your phone can show this screen and tap on it. A red sign here says so while it does."
                right={<SmallButton label="Turn on" onPress={() => DeviceAgent.openSystemSetting('accessibility')} />}
              />
            ) : null}
            {mesh.allowPeerControl && !canOpenBehind ? (
              <ListRow
                icon={Zap}
                tint="amber"
                title="Open apps from the background"
                subtitle="Allow “Display over other apps”, so your phone can open apps here even when Dex isn’t on screen."
                right={
                  <SmallButton
                    label="Allow"
                    onPress={() => DeviceAgent.openSystemSetting('overlay')}
                  />
                }
              />
            ) : null}
          </ListGroup>
        ) : null}

        <View style={styles.card}>
          <View style={styles.scanRow}>
            <Text style={styles.cardHint}>
              Find nearby Dex Mesh hosts on the same Wi-Fi router:
            </Text>
            <SmallButton
              label={scanning ? 'Scanning…' : 'Scan Wi-Fi'}
              icon={Search}
              onPress={handleScan}
              disabled={scanning}
            />
          </View>

          {peers.map(p => (
            <TouchableOpacity
              key={p.url}
              activeOpacity={0.78}
              style={[
                styles.peerRow,
                manualUrl === p.url && styles.peerRowActive,
              ]}
              onPress={() => setManualUrl(p.url)}>
              <Wifi size={15} color={colors.accentBright} />
              <Text style={styles.peerName}>{p.name}</Text>
              <Text style={styles.peerUrl}>{p.url}</Text>
            </TouchableOpacity>
          ))}

          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, styles.urlInput]}
              value={manualUrl}
              onChangeText={setManualUrl}
              placeholder="http://192.168.1.25:43127"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextInput
              style={[styles.input, styles.pinInput]}
              value={pairPinInput}
              onChangeText={setPairPinInput}
              placeholder="6-digit PIN"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              maxLength={8}
            />
          </View>

          <View style={styles.pairActionRow}>
            {pairing ? <ActivityIndicator size="small" color={colors.accentBright} /> : null}
            <SmallButton
              label={pairing ? 'Pairing…' : 'Pair device'}
              tone="accent"
              disabled={pairing}
              onPress={handlePair}
            />
          </View>

          {statusMessage ? (
            <Text style={styles.statusText}>{statusMessage}</Text>
          ) : null}
        </View>
      </Section>

      <Section label="OFFLOAD MODE & QUICK ACTIONS">
        <View style={styles.chipWrap}>
          {OFFLOAD_OPTIONS.map(opt => {
            const active = (mesh.offloadMode || 'phone_only') === opt.id;
            return (
              <TouchableOpacity
                key={opt.id}
                activeOpacity={0.78}
                style={[styles.choicePill, active && styles.choicePillActive]}
                onPress={() => onChangeMesh({ offloadMode: opt.id })}>
                <Text style={[styles.choiceLabel, active && styles.choiceLabelActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={styles.helperNote}>
          {OFFLOAD_OPTIONS.find(o => o.id === (mesh.offloadMode || 'phone_only'))?.hint}
        </Text>

        {mesh.pairedPeerUrl && onRunPrompt ? (
          <View style={styles.quickWrap}>
            <SmallButton
              label="Ring Phone"
              icon={Volume2}
              onPress={() => triggerPrompt('Ring my phone')}
            />
            <SmallButton
              label="Pull Clipboard"
              icon={Clipboard}
              onPress={() => triggerPrompt('Get clipboard from phone')}
            />
            <SmallButton
              label="Send Clipboard"
              icon={Clipboard}
              onPress={() => triggerPrompt('Send clipboard to phone')}
            />
            <SmallButton
              label="Phone Battery"
              icon={BatteryCharging}
              onPress={() => triggerPrompt("Check my phone's battery")}
            />
            <SmallButton
              label="Pull OTP"
              icon={Zap}
              onPress={() => triggerPrompt('Get latest OTP from my phone')}
            />
            <SmallButton
              label="Phone Hotspot"
              icon={Wifi}
              onPress={() => triggerPrompt("Turn on my phone's hotspot")}
            />
          </View>
        ) : null}
      </Section>

      <Section label="IR REMOTE DEFAULTS & BACKGROUND SURVIVAL">
        <Text style={styles.subHeader}>Default TV brand (when you say "turn off the TV")</Text>
        <View style={styles.chipWrap}>
          {TV_BRANDS.map(b => {
            const active = (mesh.defaultTvBrand || 'samsung') === b;
            return (
              <TouchableOpacity
                key={b}
                style={[styles.brandChip, active && styles.choicePillActive]}
                onPress={() => onChangeMesh({ defaultTvBrand: b })}>
                <Tv size={13} color={active ? colors.accentBright : colors.textMuted} />
                <Text style={[styles.brandText, active && styles.choiceLabelActive]}>
                  {b.toUpperCase()}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.subHeader}>Default AC brand (when you say "turn off AC")</Text>
        <View style={styles.chipWrap}>
          {AC_BRANDS.map(b => {
            const active = (mesh.defaultAcBrand || 'lg') === b;
            return (
              <TouchableOpacity
                key={b}
                style={[styles.brandChip, active && styles.choicePillActive]}
                onPress={() => onChangeMesh({ defaultAcBrand: b })}>
                <Text style={[styles.brandText, active && styles.choiceLabelActive]}>
                  {b.toUpperCase()}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <ListGroup>
          <ListRow
            icon={BatteryCharging}
            tint="green"
            title="Battery Unrestricted"
            subtitle="Prevent OriginOS / Android from killing Host mode or scheduled tasks"
            onPress={() => DeviceAgent.openSystemSetting('battery_optimization')}
          />
          <ListRow
            icon={Zap}
            tint="amber"
            title="Autostart"
            subtitle="Allow Dex to stay alive in the background across restarts"
            onPress={() => DeviceAgent.openSystemSetting('oem_autostart')}
          />
        </ListGroup>
      </Section>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 12,
    gap: 10,
  },
  scanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardHint: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  peerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgElevated,
  },
  peerRowActive: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  peerName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  peerUrl: {
    marginLeft: 'auto',
    fontSize: 12,
    color: colors.textMuted,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    paddingHorizontal: 12,
    fontSize: 14,
    color: colors.textPrimary,
  },
  urlInput: {
    flex: 2,
  },
  pinInput: {
    flex: 1,
  },
  pairActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
  },
  statusText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  choicePill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choicePillActive: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  choiceLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  choiceLabelActive: {
    color: colors.accentBright,
  },
  helperNote: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.textMuted,
  },
  subHeader: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  brandChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  brandText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
