import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  BatteryCharging,
  Check,
  Clipboard,
  Laptop,
  Radio,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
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
  type MeshOffloadMode,
  type MeshPeer,
  type MeshSettings,
} from '../../mesh/DexMesh';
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

interface DevicesSheetProps {
  visible: boolean;
  mesh: MeshSettings;
  onChangeMesh: (next: Partial<MeshSettings>) => void;
  onRunPrompt?: (prompt: string) => void;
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
  onClose,
}) => {
  const [localIp, setLocalIp] = useState('');
  const [deviceModel, setDeviceModel] = useState('Android');
  const [hasIr, setHasIr] = useState(false);
  const [hostRunning, setHostRunning] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [peers, setPeers] = useState<MeshPeer[]>([]);
  const [manualUrl, setManualUrl] = useState(mesh.pairedPeerUrl || '');
  const [pairPinInput, setPairPinInput] = useState('');
  const [pairing, setPairing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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
  }, []);

  useEffect(() => {
    if (!visible) return;
    setStatusMessage(null);
    setManualUrl(mesh.pairedPeerUrl || '');
    refresh();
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
      const started = await DexMesh.startHost(port, deviceModel, pin, token);
      setLocalIp(started.ip);
      setHostRunning(started.running);
      onChangeMesh({ hostEnabled: true, hostPort: started.port || port, hostPin: pin });
      setStatusMessage(
        started.ip
          ? `Host ready on http://${started.ip}:${started.port}`
          : 'Host started — connect both devices to the same Wi-Fi.',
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
        const started = await DexMesh.startHost(port, deviceModel, pin, token);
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
      const found = await DexMesh.discoverPeers(3500);
      setPeers(found);
      if (found.length === 0) {
        setStatusMessage(
          'No Dex Mesh hosts found on Wi-Fi. Turn on Host mode on your phone or type its http://192.168.x.x:43127 URL.',
        );
      } else if (!manualUrl && found[0]?.url) {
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
      const res = await DexMesh.pairWithPeer(url, pin, deviceModel);
      await NetSecrets.setSecret(SECRET_MESH_CLIENT_TOKEN, res.token);
      onChangeMesh({
        pairedPeerName: res.deviceName || res.model || 'Phone',
        pairedPeerUrl: url,
        pairedPeerHasIr: res.hasIr,
      });
      setPairPinInput('');
      setStatusMessage(`✓ Paired with ${res.deviceName} (${url}).`);
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : 'Pairing failed.');
    } finally {
      setPairing(false);
    }
  };

  const handleDisconnect = async () => {
    await NetSecrets.deleteSecret(SECRET_MESH_CLIENT_TOKEN).catch(() => false);
    onChangeMesh({
      pairedPeerName: '',
      pairedPeerUrl: '',
      pairedPeerHasIr: false,
    });
    setStatusMessage('Disconnected from paired phone.');
  };

  const triggerPrompt = (prompt: string) => {
    onClose();
    onRunPrompt?.(prompt);
  };

  const hostUrl =
    localIp && (hostRunning || mesh.hostEnabled)
      ? `http://${localIp}:${mesh.hostPort || DEFAULT_PORT}`
      : localIp
        ? `Wi-Fi IP: ${localIp}`
        : 'Connect to Wi-Fi to get a local address';

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Paired devices (Dex Mesh)"
      subtitle="Private Wi-Fi link between your phone (iQOO 15R) and tablet (Galaxy Tab A9+)">
      <Section label="THIS DEVICE — HOST MODE">
        <ListGroup>
          <ListRow
            icon={Smartphone}
            tint="blue"
            title="Host mode"
            subtitle={hostUrl}
            right={
              <ToggleSwitch
                accessibilityLabel="Host mode"
                value={mesh.hostEnabled || hostRunning}
                onValueChange={handleToggleHost}
              />
            }
          />
          <ListRow
            icon={Shield}
            tint="amber"
            title={`Pairing PIN: ${mesh.hostPin || 'Tap New'}`}
            subtitle={
              hostRunning
                ? 'Listening on your private Wi-Fi network'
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

      <Section label="PAIRED PHONE — CONNECT FROM TABLET">
        {mesh.pairedPeerUrl ? (
          <ListGroup>
            <ListRow
              icon={Laptop}
              tint="green"
              title={mesh.pairedPeerName || 'Paired Phone'}
              subtitle={`${mesh.pairedPeerUrl}${mesh.pairedPeerHasIr ? ' · Has IR blaster' : ''}`}
              right={<SmallButton label="Unpair" onPress={handleDisconnect} />}
            />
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
            title="OEM Autostart (iQOO / Vivo)"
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
