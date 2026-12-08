// ============================================
// FILE: src/context/TpiDeviceContext.tsx
// React Context for TPI BLE gas analyser connection
//
// Provides:
// - BLE scanning (all devices - discovery mode)
// - Connect / disconnect
// - Service & characteristic discovery (explorer)
// - Live monitoring of any characteristic
// - Calculated values (CO2, ratio) from raw O2/CO
// - Easy consumption via useTpiDevice() hook
// ============================================

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {Subscription} from 'react-native-ble-plx';
import {
  connectToDevice,
  destroyManager,
  disconnectDevice,
  discoverServices,
  isBleReady,
  monitorCharacteristic,
  onDeviceDisconnected,
  readCharacteristic,
  readDeviceMetadata,
  requestBlePermissions,
  startScanAll,
  stopScan,
  subscribeToReadings,
  writeCharacteristic,
  type DiscoveredService,
} from '../services/tpiBluetooth';
import type {FuelType} from '../types/gasForms';
import {withRaceTimeout} from '../utils/withTimeout';
import type {
  BleConnectionStatus,
  BleDeviceInfo,
  TpiCompleteReading,
  TpiDeviceMetadata,
  TpiGasAnalyserReading,
} from '../types/tpiDevice';
import {calculateCO2FromO2, calculateCOCO2Ratio, isO2SensorLive, tpiReadingsToFGA} from '../utils/combustion';

// ─── Context Type ───────────────────────────────────────────────

interface TpiDeviceContextValue {
  /** Current BLE connection status */
  connectionStatus: BleConnectionStatus;

  /** Error message, if any */
  error: string | null;

  /** Discovered devices during scanning */
  discoveredDevices: BleDeviceInfo[];

  /** Currently connected device info */
  connectedDevice: BleDeviceInfo | null;

  /** Discovered GATT services (after connection) */
  services: DiscoveredService[];

  /** Map of characteristic UUID → latest value */
  liveValues: Record<string, string>;

  /** Latest complete reading (raw + calculated) - used in production mode */
  latestReading: TpiCompleteReading | null;

  /** Pre-formatted FGA values ready to drop into form fields */
  fgaValues: {co: string; co2: string; ratio: string};

  /** Device metadata (serial, cal dates, battery etc.) */
  deviceMetadata: TpiDeviceMetadata | null;

  /** Fuel type used for CO2 calculation */
  fuelType: FuelType;
  setFuelType: (ft: FuelType) => void;

  /** Whether Bluetooth is available on this device */
  bleAvailable: boolean;

  /** Start scanning for ALL nearby BLE devices */
  scan: () => void;

  /** Stop scanning */
  cancelScan: () => void;

  /** Connect to a discovered device */
  connect: (device: BleDeviceInfo) => Promise<void>;

  /** Disconnect from current device */
  disconnect: () => Promise<void>;

  /** Read a single characteristic value */
  readChar: (serviceUUID: string, charUUID: string) => Promise<string | null>;

  /** Write a value to a characteristic. Pass withResponse=false for Write-Without-Response. */
  writeChar: (serviceUUID: string, charUUID: string, base64Value: string, withResponse?: boolean) => Promise<boolean>;

  /** Start monitoring a characteristic for live values */
  monitorChar: (serviceUUID: string, charUUID: string) => void;

  /** Stop monitoring a characteristic */
  stopMonitorChar: (charUUID: string) => void;

  /** Clear the latest reading */
  clearReading: () => void;

  /** True while the analyser is connected but still warming up. */
  isInitialising: boolean;
}

const TpiDeviceContext = createContext<TpiDeviceContextValue | null>(null);

// ─── Provider ───────────────────────────────────────────────────

export function TpiDeviceProvider({children}: {children: React.ReactNode}) {
  const [connectionStatus, setConnectionStatus] = useState<BleConnectionStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [discoveredDevices, setDiscoveredDevices] = useState<BleDeviceInfo[]>([]);
  const [connectedDevice, setConnectedDevice] = useState<BleDeviceInfo | null>(null);
  const [services, setServices] = useState<DiscoveredService[]>([]);
  const [liveValues, setLiveValues] = useState<Record<string, string>>({});
  const [rawReading, setRawReading] = useState<TpiGasAnalyserReading | null>(null);
  /**
   * Latched once the O2 cell reports a plausible value. The cell warms up once
   * per session and stays warm, so this must not flip back: with the probe in
   * a flue O2 legitimately falls low, and that is a reading, not warm-up.
   */
  const [o2SensorLive, setO2SensorLive] = useState(false);
  const [fuelType, setFuelType] = useState<FuelType>('Natural Gas');
  const [bleAvailable, setBleAvailable] = useState(false);
  const [deviceMetadata, setDeviceMetadata] = useState<TpiDeviceMetadata | null>(null);

  // Track subscriptions for cleanup
  const readingSubsRef = useRef<Subscription[]>([]);
  const monitorSubsRef = useRef<Map<string, Subscription>>(new Map());
  const disconnectSubRef = useRef<Subscription | null>(null);
  const scanCleanupRef = useRef<(() => void) | null>(null);

  // ─── Session safety ───────────────────────────────────────────
  //
  // The analyser used to freeze the whole app: importing a Low fire reading
  // closed the modal and fired disconnect() without awaiting it, so tapping
  // "Connect TPI" for High fire issued a connect while the previous disconnect
  // was still in flight. react-native-ble-plx returned a promise that never
  // settled, connectionStatus stuck on 'connecting', and the only way out was
  // to kill the app.
  //
  // Three things keep that from happening:
  //  1. every BLE call is raced against a timeout, so a wedged call becomes a
  //     recoverable error instead of a permanent hang;
  //  2. session transitions are serialised through one promise chain, so a
  //     connect can never overlap a disconnect;
  //  3. the live device id is tracked here rather than in React state, so
  //     teardown still works after a failed connect — previously `connect`'s
  //     error path cleared connectedDevice while the radio stayed connected,
  //     and disconnect()'s `if (!connectedDevice) return` then made cleanup a
  //     no-op, wedging the analyser until an app restart.
  const CONNECT_TIMEOUT_MS = 15000;
  const DISCONNECT_TIMEOUT_MS = 6000;
  const DISCOVERY_TIMEOUT_MS = 12000;

  const activeDeviceIdRef = useRef<string | null>(null);
  const sessionChainRef = useRef<Promise<unknown>>(Promise.resolve());

  /** Run fn once every earlier session transition has settled, pass or fail. */
  const serialiseSession = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const next = sessionChainRef.current.then(fn, fn);
    // Keep the chain alive even when a link rejects, or every later
    // transition would inherit that rejection.
    sessionChainRef.current = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }, []);

  // Check BLE availability on mount
  useEffect(() => {
    isBleReady().then(setBleAvailable).catch(() => setBleAvailable(false));
  }, []);

  // ─── Computed: latest complete reading ──────────────────────────

  /**
   * True while the analyser is reporting but not yet measuring. The UI shows
   * "Initialising" instead of numbers, because a frame of zeroes renders as
   * CO2 = 11.7% — CO2max for natural gas, the theoretical ceiling, not a
   * reading.
   */
  useEffect(() => {
    if (!o2SensorLive && isO2SensorLive(rawReading?.o2)) setO2SensorLive(true);
  }, [rawReading?.o2, o2SensorLive]);

  /**
   * True only while the instrument itself says a sensor is not ready — it puts
   * "Initializing - 0" on the O2 characteristic for about 21 seconds after a
   * cold power-on, and says nothing of the kind when it is already warm.
   *
   * Deliberately driven by that statement rather than by a missing O2 value.
   * The two are not the same thing: a faulty cell also produces no value, and
   * treating that as warm-up would disable controls indefinitely. When the
   * statement stops, this stops; an analyser that was already on never makes
   * it, so nothing is gated at all.
   */
  const isInitialising = connectionStatus === 'connected'
    && !o2SensorLive
    && !!rawReading?.o2StatusText;

  const latestReading: TpiCompleteReading | null = useMemo(() => {
    if (!rawReading) return null;

    // Derived values are withheld during warm-up rather than shown as the
    // theoretical maximum.
    if (!o2SensorLive) {
      return {...rawReading, co2: null, ratio: null};
    }

    const co2 = calculateCO2FromO2(rawReading.o2, fuelType);
    const ratio = calculateCOCO2Ratio(rawReading.co, co2);

    return {
      ...rawReading,
      co2,
      ratio,
    };
  }, [rawReading, fuelType, o2SensorLive]);

  // ─── Computed: FGA form values (ready to populate fields) ──────

  const fgaValues = useMemo(() => {
    if (!latestReading) return {co: '', co2: '', ratio: ''};
    // Blank while initialising. These values populate gas safety certificate
    // fields, so a startup 11.7% must never be importable onto a document.
    if (!o2SensorLive) return {co: '', co2: '', ratio: ''};
    return tpiReadingsToFGA(latestReading.o2, latestReading.co, fuelType);
  }, [latestReading, fuelType, o2SensorLive]);

  // ─── Scan (all devices) ───────────────────────────────────────

  const scan = useCallback(async () => {
    setError(null);
    setDiscoveredDevices([]);

    const hasPermissions = await requestBlePermissions();
    if (!hasPermissions) {
      setError('Bluetooth permissions not granted. Check Settings.');
      return;
    }

    const ready = await isBleReady();
    if (!ready) {
      setError('Bluetooth is turned off. Please enable Bluetooth.');
      return;
    }

    setBleAvailable(true);
    setConnectionStatus('scanning');

    const cleanup = startScanAll((device) => {
      setDiscoveredDevices((prev) => {
        if (prev.find((d) => d.id === device.id)) return prev;
        return [...prev, device];
      });
    }, 15_000);

    scanCleanupRef.current = cleanup;

    // Auto-reset status after timeout
    setTimeout(() => {
      setConnectionStatus((curr) => curr === 'scanning' ? 'idle' : curr);
    }, 15_500);
  }, []);

  const cancelScan = useCallback(() => {
    scanCleanupRef.current?.();
    scanCleanupRef.current = null;
    stopScan();
    setConnectionStatus((curr) => curr === 'scanning' ? 'idle' : curr);
  }, []);

  // ─── Connect ──────────────────────────────────────────────────

  /**
   * Release whatever session exists, whether or not React state agrees that
   * one does. Safe to call when nothing is connected.
   */
  const releaseSession = useCallback(async () => {
    cleanupSubscriptions();
    const staleId = activeDeviceIdRef.current;
    activeDeviceIdRef.current = null;
    if (!staleId) return;
    try {
      await withRaceTimeout(
        () => disconnectDevice(staleId),
        {timeoutMs: DISCONNECT_TIMEOUT_MS, label: 'TPI disconnect'},
      );
    } catch (err) {
      // Timed out or the stack had already dropped it. Either way the id is
      // forgotten, so the next connect starts from a clean slate.
      console.warn('[TPI] Release failed, continuing anyway:', err);
    }
  }, []);

  const connect = useCallback((device: BleDeviceInfo) => serialiseSession(async () => {
    try {
      setError(null);
      setConnectionStatus('connecting');
      cancelScan();
      setServices([]);
      setLiveValues({});
      setDeviceMetadata(null);
      // A new session makes no assumption either way: the analyser may have
      // been on for an hour, in which case it never reports warming up.
      setO2SensorLive(false);

      // Always tear down first. The previous session's disconnect may still
      // have been in flight (importing a reading used to fire it and move on),
      // and connecting on top of that is what hung the radio.
      await releaseSession();

      await withRaceTimeout(
        () => connectToDevice(device.id),
        {timeoutMs: CONNECT_TIMEOUT_MS, label: 'TPI connect'},
      );
      activeDeviceIdRef.current = device.id;

      setConnectedDevice(device);
      setConnectionStatus('connected');

      // Monitor for unexpected disconnection
      disconnectSubRef.current = onDeviceDisconnected(device.id, () => {
        // The radio dropped on its own; forget the id so the next connect
        // does not try to release a session that no longer exists.
        activeDeviceIdRef.current = null;
        setConnectionStatus('idle');
        setConnectedDevice(null);
        setServices([]);
        setLiveValues({});
        setDeviceMetadata(null);
        cleanupSubscriptions();
      });

      // Discover services automatically
      try {
        const discovered = await withRaceTimeout(
          () => discoverServices(device.id),
          {timeoutMs: DISCOVERY_TIMEOUT_MS, label: 'TPI service discovery'},
        );
        setServices(discovered);
      } catch (err) {
        // Non-fatal: the connection is usable, the explorer just stays empty.
        console.warn('[TPI] Service discovery error:', err);
      }

      // Read device metadata (serial, cal dates, battery)
      try {
        const meta = await withRaceTimeout(
          () => readDeviceMetadata(device.id),
          {timeoutMs: DISCOVERY_TIMEOUT_MS, label: 'TPI metadata read'},
        );
        setDeviceMetadata(meta);
      } catch (err) {
        // Non-fatal: serial, calibration dates and battery stay unknown.
        console.warn('[TPI] Metadata read error:', err);
      }

      // If known TPI model, also subscribe to production readings
      if (device.model) {
        const subs = subscribeToReadings(device.id, device.model, (partial) => {
          // Order matters: spread prev first, then the incoming partial, then
          // stamp the time. Previously ...prev came *after* timestamp, so the
          // old timestamp always won and readings looked fresh when they were
          // minutes stale.
          setRawReading((prev) => ({
            o2: null,
            co: null,
            flueTemp: null,
            ambientTemp: null,
            pressure: null,
            efficiency: null,
            ...prev,
            ...partial,
            timestamp: new Date(),
          }));
        });
        readingSubsRef.current = subs;
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to connect';
      // Hand back the radio before surfacing the error. Without this the
      // analyser stayed physically connected while the app believed it was
      // not, and every later attempt failed the same way until a restart.
      await releaseSession();
      setError(message);
      setConnectionStatus('error');
      setConnectedDevice(null);
      setServices([]);
      setLiveValues({});
      setDeviceMetadata(null);
    }
  }), [cancelScan, releaseSession, serialiseSession]);

  // ─── Disconnect ───────────────────────────────────────────────

  const disconnect = useCallback(() => serialiseSession(async () => {
    // No `if (!connectedDevice) return` guard. React state and the radio can
    // disagree — a failed connect clears the state while the device stays
    // connected — and that guard turned cleanup into a no-op in exactly the
    // case that needed it. releaseSession is safe when nothing is connected.
    setConnectionStatus('disconnecting');
    await releaseSession();
    setConnectedDevice(null);
    setServices([]);
    setLiveValues({});
    setDeviceMetadata(null);
    setO2SensorLive(false);
    setConnectionStatus('idle');
  }), [releaseSession, serialiseSession]);

  // ─── Characteristic read / monitor ────────────────────────────

  const readChar = useCallback(async (serviceUUID: string, charUUID: string) => {
    if (!connectedDevice) return null;
    const val = await readCharacteristic(connectedDevice.id, serviceUUID, charUUID);
    if (val) {
      setLiveValues((prev) => ({...prev, [charUUID]: val}));
    }
    return val;
  }, [connectedDevice]);

  const writeChar = useCallback(async (serviceUUID: string, charUUID: string, base64Value: string, withResponse: boolean = true) => {
    if (!connectedDevice) return false;
    return writeCharacteristic(connectedDevice.id, serviceUUID, charUUID, base64Value, withResponse);
  }, [connectedDevice]);

  const monitorChar = useCallback((serviceUUID: string, charUUID: string) => {
    if (!connectedDevice) return;

    // Don't double-subscribe
    if (monitorSubsRef.current.has(charUUID)) return;

    const sub = monitorCharacteristic(
      connectedDevice.id,
      serviceUUID,
      charUUID,
      (value) => {
        setLiveValues((prev) => ({...prev, [charUUID]: value}));
      },
    );

    monitorSubsRef.current.set(charUUID, sub);
  }, [connectedDevice]);

  const stopMonitorChar = useCallback((charUUID: string) => {
    const sub = monitorSubsRef.current.get(charUUID);
    if (sub) {
      sub.remove();
      monitorSubsRef.current.delete(charUUID);
    }
  }, []);

  // ─── Cleanup Helpers ──────────────────────────────────────────

  function cleanupSubscriptions() {
    readingSubsRef.current.forEach((sub) => sub.remove());
    readingSubsRef.current = [];
    monitorSubsRef.current.forEach((sub) => sub.remove());
    monitorSubsRef.current.clear();
    disconnectSubRef.current?.remove();
    disconnectSubRef.current = null;
  }

  const clearReading = useCallback(() => {
    setRawReading(null);
    setLiveValues({});
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupSubscriptions();
      scanCleanupRef.current?.();
      destroyManager();
    };
  }, []);

  // ─── Value ────────────────────────────────────────────────────

  const value = useMemo<TpiDeviceContextValue>(
    () => ({
      connectionStatus,
      error,
      discoveredDevices,
      connectedDevice,
      services,
      liveValues,
      latestReading,
      fgaValues,
      deviceMetadata,
      fuelType,
      setFuelType,
      bleAvailable,
      scan,
      cancelScan,
      connect,
      disconnect,
      readChar,
      writeChar,
      monitorChar,
      stopMonitorChar,
      clearReading,
      isInitialising,
    }),
    [
      connectionStatus,
      error,
      discoveredDevices,
      connectedDevice,
      services,
      liveValues,
      latestReading,
      fgaValues,
      deviceMetadata,
      fuelType,
      bleAvailable,
      scan,
      cancelScan,
      connect,
      disconnect,
      readChar,
      writeChar,
      monitorChar,
      stopMonitorChar,
      clearReading,
      isInitialising,
    ],
  );

  return (
    <TpiDeviceContext.Provider value={value}>
      {children}
    </TpiDeviceContext.Provider>
  );
}

// ─── Hook ───────────────────────────────────────────────────────

export function useTpiDevice(): TpiDeviceContextValue {
  const ctx = useContext(TpiDeviceContext);
  if (!ctx) {
    throw new Error('useTpiDevice must be used within a TpiDeviceProvider');
  }
  return ctx;
}

export default TpiDeviceContext;
