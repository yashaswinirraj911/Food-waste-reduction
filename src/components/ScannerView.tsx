import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Camera,
  CameraOff,
  CheckCircle2,
  ExternalLink,
  Focus,
  ImageUp,
  Layers,
  PackageCheck,
  Plus,
  RefreshCw,
  Save,
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SwitchCamera,
  WifiOff,
} from 'lucide-react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  CATEGORY_SHELF_PROFILE,
  FOOD_CATEGORIES,
  STORAGE_CONDITIONS,
  calculateDaysRemaining,
  calculateExpiryStatus,
  formatINR,
  predictProductFreshness,
  toIsoDate,
} from '../../shared/domain.js';
import type {
  BarcodeLookupResponse,
  ExternalProductInfo,
  FoodCategory,
  Product,
  ProductInput,
  ProductWithMeta,
  StorageCondition,
} from '../../shared/types.js';
import { useTranslation } from '../i18n/LanguageContext.js';
import { ApiSyncError, api } from '../services/api.js';
import { ExpiryStatusBadge, RiskBadge } from './StatusBadge.js';

interface NativeBarcodeDetector {
  detect: (
    image: ImageBitmapSource,
  ) => Promise<Array<{ rawValue: string; format: string }>>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

const REQUESTED_NATIVE_FORMATS = [
  'qr_code',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
];

function createZxingReader(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

function checkGs1Mod10(digits: string): boolean {
  const arr = digits.split('').map(Number);
  const check = arr[arr.length - 1];
  let sum = 0;
  for (let i = arr.length - 2, pos = 1; i >= 0; i--, pos++) {
    sum += arr[i] * (pos % 2 === 1 ? 3 : 1);
  }
  return check === (10 - (sum % 10)) % 10;
}

function isValidBarcodeRead(code: string, format: string): boolean {
  const clean = code.trim();
  if (!clean) return false;
  const fmt = format.toUpperCase();

  if (fmt.includes('CODE_39') && clean.length < 4) {
    return false;
  }
  if (fmt.includes('EAN_13') || fmt.includes('EAN13')) {
    return /^\d{13}$/.test(clean) && checkGs1Mod10(clean);
  }
  if (fmt.includes('EAN_8') || fmt.includes('EAN8')) {
    return /^\d{8}$/.test(clean) && checkGs1Mod10(clean);
  }
  if (fmt.includes('UPC_A') || fmt.includes('UPCA')) {
    return /^\d{12}$/.test(clean) && checkGs1Mod10(clean);
  }
  return true;
}

function playScanBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1100, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // ignore audio restrictions
  }
}

interface ScannerViewProps {
  onAddProductWithBarcode: (
    barcode: string,
    prefill?: Partial<ProductInput>,
  ) => void;
  onViewProduct: (product: ProductWithMeta) => void;
  onProductSaved?: () => Promise<void>;
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  onAddProductWithBarcode,
  onViewProduct,
  onProductSaved,
}) => {
  const { t } = useTranslation();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const resultPanelRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const isScanningRef = useRef(false);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const nativeDetectorRef = useRef<NativeBarcodeDetector | null>(null);
  const pendingHitRef = useRef<{
    code: string;
    format: string;
    ts: number;
  } | null>(null);
  const sessionLookupCacheRef = useRef<Map<string, BarcodeLookupResponse>>(
    new Map(),
  );
  const inflightCodeRef = useRef<string | null>(null);

  const [cameraState, setCameraState] = useState<
    'idle' | 'starting' | 'active' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [engineUsed, setEngineUsed] = useState<'native' | 'zxing' | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment',
  );
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraInfo, setCameraInfo] = useState<string>('');
  const [framesScanned, setFramesScanned] = useState<number>(0);

  const [detectedCode, setDetectedCode] = useState<string | null>(null);
  const [detectedFormat, setDetectedFormat] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<BarcodeLookupResponse | null>(
    null,
  );
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  // Separate batch / Add-to-Inventory form state (user-entered fields)
  const [showAddBatchForm, setShowAddBatchForm] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCategory, setDraftCategory] =
    useState<FoodCategory>('Packaged foods');
  const [draftStorage, setDraftStorage] =
    useState<StorageCondition>('pantry');
  const [draftPurchaseDate, setDraftPurchaseDate] = useState(toIsoDate());
  const [draftExpiry, setDraftExpiry] = useState('');
  const [draftQty, setDraftQty] = useState('1');
  const [draftUnit, setDraftUnit] = useState('pcs');
  const [draftPrice, setDraftPrice] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickSaveMessage, setQuickSaveMessage] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  // Freshness assessment ONLY evaluated when user has entered or QR/GS1 provided an actual expiry date
  const liveBatchFreshness = useMemo(() => {
    if (!draftExpiry || !/^\d{4}-\d{2}-\d{2}$/.test(draftExpiry)) {
      return null;
    }
    const today = toIsoDate();
    const previewProduct: Product = {
      id: 'preview-batch',
      name: draftName || 'Scanned Product',
      category: draftCategory,
      quantity: Number(draftQty) || 1,
      unit: draftUnit || 'pcs',
      purchaseDate: draftPurchaseDate || today,
      expiryDate: draftExpiry,
      purchasePrice: Number(draftPrice) || 0,
      barcode: lookupResult?.barcode || detectedCode,
      storageCondition: draftStorage,
      notes: draftNotes || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return {
      daysRemaining: calculateDaysRemaining(previewProduct.expiryDate, today),
      expiryStatus: calculateExpiryStatus(
        previewProduct.expiryDate,
        undefined,
        today,
      ),
      prediction: predictProductFreshness(previewProduct, today),
    };
  }, [
    detectedCode,
    draftCategory,
    draftExpiry,
    draftName,
    draftNotes,
    draftPrice,
    draftPurchaseDate,
    draftQty,
    draftStorage,
    draftUnit,
    lookupResult?.barcode,
  ]);

  const estimateExpiryForCategory = useCallback((cat: FoodCategory): string => {
    const days = CATEGORY_SHELF_PROFILE[cat].typicalDays;
    const d = new Date();
    d.setDate(d.getDate() + days);
    return toIsoDate(d);
  }, []);

  const populateDraftFromLookup = useCallback(
    (res: BarcodeLookupResponse) => {
      const ext = res.externalProduct;
      const existing = res.product;
      setDraftPurchaseDate(toIsoDate());
      setDraftPrice('');
      setDuplicateWarning(null);

      if (ext) {
        setDraftName(ext.name);
        setDraftCategory(ext.category);
        setDraftStorage(ext.storageCondition);
        setDraftQty(String(ext.parsedQuantity));
        setDraftUnit(ext.parsedUnit);
        setDraftExpiry(
          res.parsedExpiryDate ||
            ext.estimatedExpiryDate ||
            estimateExpiryForCategory(ext.category),
        );
        setDraftNotes(
          ext.brand
            ? `Brand: ${ext.brand} (${ext.source})`
            : `Retrieved via ${ext.source}`,
        );
      } else if (existing) {
        setDraftName(existing.name);
        setDraftCategory(existing.category);
        setDraftStorage(existing.storageCondition);
        setDraftQty(String(existing.quantity));
        setDraftUnit(existing.unit);
        setDraftExpiry(
          res.parsedExpiryDate || estimateExpiryForCategory(existing.category),
        );
        setDraftNotes('');
      } else {
        setDraftName('');
        setDraftCategory('Packaged foods');
        setDraftStorage('pantry');
        setDraftQty('1');
        setDraftUnit('pcs');
        setDraftExpiry(
          res.parsedExpiryDate || estimateExpiryForCategory('Packaged foods'),
        );
        setDraftNotes('');
      }
    },
    [estimateExpiryForCategory],
  );

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(cameras);
    } catch {
      // ignore enumeration failure before permissions
    }
  }, []);

  const stopScanner = useCallback(() => {
    isScanningRef.current = false;
    pendingHitRef.current = null;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
    setCameraInfo('');
    setFramesScanned(0);
    setCameraState('idle');
  }, []);

  useEffect(() => {
    void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.(
        'devicechange',
        refreshDevices,
      );
      stopScanner();
    };
  }, [refreshDevices, stopScanner]);

  const performInventoryLookup = useCallback(
    async (
      code: string,
      format: string,
      options?: { playBeep?: boolean; forceRefresh?: boolean },
    ) => {
      const cleanCode = code.trim();
      if (!cleanCode) return;

      // Prevent duplicate in-flight API requests for the same code
      if (!options?.forceRefresh && inflightCodeRef.current === cleanCode) {
        return;
      }

      if (options?.playBeep) playScanBeep();
      setDetectedCode(cleanCode);
      setDetectedFormat(format);
      setLookupError(null);
      setQuickSaveMessage(null);
      setDuplicateWarning(null);
      setShowAddBatchForm(false);

      window.setTimeout(() => {
        resultPanelRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }, 60);

      // Use cached response for identical consecutive scans unless user requests retry
      if (!options?.forceRefresh) {
        const cached = sessionLookupCacheRef.current.get(cleanCode);
        if (cached) {
          setLookupResult(cached);
          populateDraftFromLookup(cached);
          setShowAddBatchForm(!cached.found);
          return;
        }
      }

      inflightCodeRef.current = cleanCode;
      setLookupLoading(true);
      setLookupResult(null);

      try {
        const res = await api.findByBarcode(
          cleanCode,
          Boolean(options?.forceRefresh),
        );
        // Only cache deterministic lookups (never network_error or api_unavailable)
        if (
          res.externalLookupStatus !== 'network_error' &&
          res.externalLookupStatus !== 'api_unavailable'
        ) {
          sessionLookupCacheRef.current.set(cleanCode, res);
        }
        setLookupResult(res);
        populateDraftFromLookup(res);
        setShowAddBatchForm(
          !res.found &&
            res.externalLookupStatus !== 'qr_url' &&
            res.externalLookupStatus !== 'qr_unrelated' &&
            res.externalLookupStatus !== 'invalid_barcode',
        );
      } catch (err) {
        setLookupError(
          err instanceof ApiSyncError
            ? err.message
            : 'Internet connection failure or backend server unreachable.',
        );
        setLookupResult(null);
      } finally {
        inflightCodeRef.current = null;
        setLookupLoading(false);
      }
    },
    [populateDraftFromLookup],
  );

  const detectNativeFormats = async (): Promise<
    NativeBarcodeDetectorConstructor | null
  > => {
    const win = window as unknown as {
      BarcodeDetector?: NativeBarcodeDetectorConstructor;
    };
    if (!win.BarcodeDetector) return null;
    try {
      if (win.BarcodeDetector.getSupportedFormats) {
        const supported = await win.BarcodeDetector.getSupportedFormats();
        if (!supported || supported.length === 0) return null;
      }
      return win.BarcodeDetector;
    } catch {
      return null;
    }
  };

  const decodeCurrentVideoFrame = useCallback(
    async (
      v: HTMLVideoElement,
      passIndex: number,
    ): Promise<{ code: string; format: string; engine: 'native' | 'zxing' } | null> => {
      if (v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
        return null;
      }

      if (nativeDetectorRef.current) {
        try {
          const hits = await nativeDetectorRef.current.detect(v);
          for (const hit of hits) {
            if (
              hit.rawValue &&
              isValidBarcodeRead(hit.rawValue, hit.format.toUpperCase())
            ) {
              return {
                code: hit.rawValue,
                format: hit.format.toUpperCase(),
                engine: 'native',
              };
            }
          }
        } catch {
          // fall through to ZXing
        }
      }

      if (!zxingReaderRef.current) {
        zxingReaderRef.current = createZxingReader();
      }
      if (!fullCanvasRef.current) {
        fullCanvasRef.current = document.createElement('canvas');
      }
      const fullCanvas = fullCanvasRef.current;
      if (
        fullCanvas.width !== v.videoWidth ||
        fullCanvas.height !== v.videoHeight
      ) {
        fullCanvas.width = v.videoWidth;
        fullCanvas.height = v.videoHeight;
      }
      const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
      if (!fullCtx) return null;
      fullCtx.drawImage(v, 0, 0, fullCanvas.width, fullCanvas.height);

      const tryDecodeCanvas = (
        canvas: HTMLCanvasElement,
      ): { code: string; format: string; engine: 'zxing' } | null => {
        try {
          const res = zxingReaderRef.current?.decodeFromCanvas(canvas);
          if (res && res.getText()) {
            const fmt = String(
              BarcodeFormat[res.getBarcodeFormat()] || 'CODE',
            );
            const code = res.getText();
            if (isValidBarcodeRead(code, fmt)) {
              return { code, format: fmt, engine: 'zxing' };
            }
          }
        } catch {
          // ignore NotFoundException
        }
        return null;
      };

      const fullHit = tryDecodeCanvas(fullCanvas);
      if (fullHit) return fullHit;

      if (passIndex % 2 === 1) {
        if (!cropCanvasRef.current) {
          cropCanvasRef.current = document.createElement('canvas');
        }
        const cropCanvas = cropCanvasRef.current;
        const sx = Math.round(v.videoWidth * 0.15);
        const sy = Math.round(v.videoHeight * 0.18);
        const sw = Math.max(120, Math.round(v.videoWidth * 0.7));
        const sh = Math.max(120, Math.round(v.videoHeight * 0.64));
        const targetW = Math.max(720, sw);
        const targetH = Math.round((targetW / sw) * sh);
        cropCanvas.width = targetW;
        cropCanvas.height = targetH;
        const cropCtx = cropCanvas.getContext('2d', {
          willReadFrequently: true,
        });
        if (cropCtx) {
          cropCtx.filter = 'contrast(1.35) grayscale(1)';
          cropCtx.drawImage(v, sx, sy, sw, sh, 0, 0, targetW, targetH);
          cropCtx.filter = 'none';
          const cropHit = tryDecodeCanvas(cropCanvas);
          if (cropHit) return cropHit;
        }
      }

      if (passIndex % 3 === 0) {
        if (!rotCanvasRef.current) {
          rotCanvasRef.current = document.createElement('canvas');
        }
        const rotCanvas = rotCanvasRef.current;
        rotCanvas.width = fullCanvas.height;
        rotCanvas.height = fullCanvas.width;
        const rotCtx = rotCanvas.getContext('2d', { willReadFrequently: true });
        if (rotCtx) {
          rotCtx.save();
          rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
          rotCtx.rotate(Math.PI / 2);
          rotCtx.drawImage(
            fullCanvas,
            -fullCanvas.width / 2,
            -fullCanvas.height / 2,
          );
          rotCtx.restore();
          const rotHit = tryDecodeCanvas(rotCanvas);
          if (rotHit) return rotHit;
        }
      }

      return null;
    },
    [],
  );

  const acceptConfirmedHit = useCallback(
    (hit: { code: string; format: string; engine: 'native' | 'zxing' }): boolean => {
      const fmt = hit.format.toUpperCase();
      const isSingleShotTrusted =
        fmt.includes('QR') ||
        fmt.includes('EAN_13') ||
        fmt.includes('EAN13') ||
        fmt.includes('EAN_8') ||
        fmt.includes('EAN8') ||
        fmt.includes('UPC_A') ||
        fmt.includes('UPCA');

      if (isSingleShotTrusted) {
        pendingHitRef.current = null;
        return true;
      }

      const now = Date.now();
      const prev = pendingHitRef.current;
      if (prev && prev.code === hit.code && now - prev.ts <= 1500) {
        pendingHitRef.current = null;
        return true;
      }

      pendingHitRef.current = {
        code: hit.code,
        format: hit.format,
        ts: now,
      };
      return false;
    },
    [],
  );

  const startScanner = useCallback(
    async (
      requestedFacing: 'environment' | 'user' = facingMode,
      requestedDeviceId?: string,
    ) => {
      stopScanner();
      setCameraError(null);
      setLookupError(null);

      if (
        !window.isSecureContext &&
        location.hostname !== 'localhost' &&
        location.hostname !== '127.0.0.1'
      ) {
        setCameraState('error');
        setCameraError(t('scan.errInsecure'));
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setCameraError(
          `${t('scan.errNoCamera')} (navigator.mediaDevices.getUserMedia unavailable).`,
        );
        return;
      }

      setCameraState('starting');

      try {
        const constraints: MediaStreamConstraints = requestedDeviceId
          ? {
              audio: false,
              video: {
                deviceId: { exact: requestedDeviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
            }
          : {
              audio: false,
              video: {
                facingMode: { ideal: requestedFacing },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
            };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (firstErr) {
          if (requestedDeviceId) {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: { deviceId: { exact: requestedDeviceId } },
            });
          } else {
            if (
              firstErr instanceof DOMException &&
              (firstErr.name === 'NotAllowedError' ||
                firstErr.name === 'PermissionDeniedError')
            ) {
              throw firstErr;
            }
            stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: true,
            });
          }
        }

        streamRef.current = stream;

        const videoEl = videoRef.current;
        if (!videoEl) {
          stopScanner();
          return;
        }

        videoEl.srcObject = stream;
        isScanningRef.current = true;
        setCameraState('active');

        try {
          await videoEl.play();
        } catch (playErr) {
          if (
            playErr instanceof DOMException &&
            playErr.name === 'NotAllowedError'
          ) {
            throw playErr;
          }
        }

        const activeTrack = stream.getVideoTracks()[0];
        const trackSettings = activeTrack?.getSettings();
        if (trackSettings?.deviceId) {
          setSelectedDeviceId(trackSettings.deviceId);
        }
        const updateCamLabel = () => {
          const w = videoEl.videoWidth || trackSettings?.width || 0;
          const h = videoEl.videoHeight || trackSettings?.height || 0;
          setCameraInfo(
            `${activeTrack?.label || 'Camera'}${w && h ? ` (${w}×${h})` : ''}`,
          );
        };
        updateCamLabel();
        videoEl.onloadedmetadata = updateCamLabel;

        void refreshDevices();

        const NativeDetectorCtor = await detectNativeFormats();
        if (NativeDetectorCtor) {
          const supported = NativeDetectorCtor.getSupportedFormats
            ? await NativeDetectorCtor.getSupportedFormats()
            : REQUESTED_NATIVE_FORMATS;
          const formats = REQUESTED_NATIVE_FORMATS.filter((f) =>
            supported.includes(f),
          );
          nativeDetectorRef.current = new NativeDetectorCtor(
            formats.length > 0 ? { formats } : undefined,
          );
          setEngineUsed('native');
        } else {
          nativeDetectorRef.current = null;
          setEngineUsed('zxing');
        }
        zxingReaderRef.current = createZxingReader();

        let tickCount = 0;
        const scanTick = async () => {
          if (!isScanningRef.current || !videoRef.current) return;
          const v = videoRef.current;
          if (v.readyState >= 2 && v.videoWidth > 0) {
            tickCount += 1;
            setFramesScanned(tickCount);
            const hit = await decodeCurrentVideoFrame(v, tickCount);
            if (hit && isScanningRef.current && acceptConfirmedHit(hit)) {
              setEngineUsed(hit.engine);
              stopScanner();
              await performInventoryLookup(hit.code, hit.format, {
                playBeep: true,
              });
              return;
            }
          }
          if (isScanningRef.current) {
            timerRef.current = window.setTimeout(() => {
              void scanTick();
            }, 180);
          }
        };

        timerRef.current = window.setTimeout(() => {
          void scanTick();
        }, 200);
      } catch (err) {
        stopScanner();
        setCameraState('error');
        const name = err instanceof DOMException ? err.name : '';
        const detail = err instanceof Error ? err.message : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            `${t('scan.errPermission')} (${name}). Allow camera permissions in your browser settings.`,
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(`${t('scan.errNoCamera')} (${name})`);
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError(
            `${t('scan.errInUse')} (${name}: close other apps/tabs using the camera).`,
          );
        } else {
          setCameraError(
            detail
              ? `${name ? `${name}: ` : ''}${detail}`
              : t('scan.errNoCamera'),
          );
        }
      }
    },
    [
      acceptConfirmedHit,
      decodeCurrentVideoFrame,
      facingMode,
      performInventoryLookup,
      refreshDevices,
      stopScanner,
      t,
    ],
  );

  const handleManualSnapshotScan = async () => {
    if (!videoRef.current) return;
    const hit =
      (await decodeCurrentVideoFrame(videoRef.current, 1)) ||
      (await decodeCurrentVideoFrame(videoRef.current, 3));
    if (hit) {
      setEngineUsed(hit.engine);
      stopScanner();
      await performInventoryLookup(hit.code, hit.format, { playBeep: true });
    } else {
      setLookupError(
        'No valid barcode or QR code detected in the current frame. Hold steady and ensure the code is clearly visible.',
      );
    }
  };

  const handleSwitchCamera = () => {
    if (videoDevices.length > 1) {
      const currentIdx = videoDevices.findIndex(
        (d) => d.deviceId === selectedDeviceId,
      );
      const nextIdx =
        currentIdx >= 0 ? (currentIdx + 1) % videoDevices.length : 0;
      const nextDevice = videoDevices[nextIdx];
      setSelectedDeviceId(nextDevice.deviceId);
      if (cameraState === 'active') {
        void startScanner(facingMode, nextDevice.deviceId);
      }
      return;
    }
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (cameraState === 'active') {
      void startScanner(nextFacing);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLookupError(null);
    const objectUrl = URL.createObjectURL(file);

    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Failed to load image'));
        img.src = objectUrl;
      });

      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }

      const NativeDetectorCtor = await detectNativeFormats();
      if (NativeDetectorCtor) {
        try {
          const detector = new NativeDetectorCtor({
            formats: REQUESTED_NATIVE_FORMATS,
          });
          const hits = await detector.detect(canvas);
          for (const hit of hits) {
            if (
              hit.rawValue &&
              isValidBarcodeRead(hit.rawValue, hit.format.toUpperCase())
            ) {
              setEngineUsed('native');
              await performInventoryLookup(
                hit.rawValue,
                hit.format.toUpperCase(),
                { playBeep: true },
              );
              return;
            }
          }
        } catch {
          // fallback to ZXing
        }
      }

      const reader = createZxingReader();
      let result: ReturnType<BrowserMultiFormatReader['decodeFromCanvas']> | null =
        null;
      try {
        result = reader.decodeFromCanvas(canvas);
      } catch {
        // Fallback: contrast-enhanced grayscale and 90-degree rotation
        const altCanvas = document.createElement('canvas');
        altCanvas.width = canvas.width;
        altCanvas.height = canvas.height;
        const altCtx = altCanvas.getContext('2d');
        if (altCtx) {
          altCtx.filter = 'contrast(1.4) grayscale(1)';
          altCtx.drawImage(canvas, 0, 0);
          try {
            result = reader.decodeFromCanvas(altCanvas);
          } catch {
            const rotCanvas = document.createElement('canvas');
            rotCanvas.width = canvas.height;
            rotCanvas.height = canvas.width;
            const rotCtx = rotCanvas.getContext('2d');
            if (rotCtx) {
              rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
              rotCtx.rotate(Math.PI / 2);
              rotCtx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
              result = reader.decodeFromCanvas(rotCanvas);
            }
          }
        }
      }
      if (!result) throw new Error('No barcode detected');
      const fmt = String(
        BarcodeFormat[result.getBarcodeFormat()] || 'IMAGE_CODE',
      );
      setEngineUsed('zxing');
      await performInventoryLookup(result.getText(), fmt, { playBeep: true });
    } catch {
      setLookupError(
        'No valid QR code or barcode (EAN-13, EAN-8, UPC-A, UPC-E, CODE-128, CODE-39) detected in that image.',
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      e.target.value = '';
    }
  };

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    void performInventoryLookup(manualCode.trim(), 'MANUAL', {
      playBeep: false,
    });
  };

  const saveBatchToInventory = async (allowSeparateBatch: boolean) => {
    const codeToSave = lookupResult?.barcode || detectedCode;
    if (!codeToSave || !draftName.trim() || !draftExpiry || draftPrice === '') {
      return;
    }

    setQuickSaving(true);
    setLookupError(null);
    setDuplicateWarning(null);
    try {
      await api.createProduct({
        name: draftName.trim(),
        category: draftCategory,
        quantity: Math.max(0.01, Number(draftQty) || 1),
        unit: draftUnit.trim() || 'pcs',
        purchaseDate: draftPurchaseDate || toIsoDate(),
        expiryDate: draftExpiry,
        purchasePrice: Math.max(0, Number(draftPrice) || 0),
        barcode: codeToSave,
        storageCondition: draftStorage,
        notes: draftNotes.trim() || null,
        allowSeparateBatch,
      });

      // Refresh cached barcode result from backend so matchingBatches reflects new batch
      sessionLookupCacheRef.current.delete(codeToSave);
      const refreshed = await api.findByBarcode(codeToSave, true);
      sessionLookupCacheRef.current.set(codeToSave, refreshed);
      setLookupResult(refreshed);
      setShowAddBatchForm(false);
      setQuickSaveMessage(
        allowSeparateBatch
          ? 'Separate batch saved to inventory!'
          : 'Product saved to inventory!',
      );

      if (onProductSaved) {
        await onProductSaved();
      }
    } catch (err) {
      if (err instanceof ApiSyncError && err.status === 409) {
        setDuplicateWarning(err.message);
      } else {
        setLookupError(
          err instanceof Error ? err.message : 'Failed to save product.',
        );
      }
    } finally {
      setQuickSaving(false);
    }
  };

  const handleQuickSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void saveBatchToInventory(false);
  };

  const handleDraftCategoryChange = (cat: FoodCategory) => {
    setDraftCategory(cat);
    const profile = CATEGORY_SHELF_PROFILE[cat];
    setDraftStorage(profile.idealStorage);
  };

  const formatDaysLabel = (days: number) => {
    if (days < 0) return t('inv.expiredAgo', { days: Math.abs(days) });
    if (days === 0) return t('inv.expiresToday');
    return t('inv.daysLeft', { days });
  };

  const renderExternalProductSection = (ext: ExternalProductInfo) => {
    const nutr = ext.nutritionPer100g;
    return (
      <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/25 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
            <PackageCheck className="h-4 w-4" />
            Retrieved Product Details ({ext.source})
          </span>
          {ext.nutriscoreGrade && (
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-slate-700 shadow-2xs">
              Nutri-Score: {ext.nutriscoreGrade}
            </span>
          )}
        </div>

        {/* Image + Primary Details */}
        <div className="flex items-start gap-4">
          {ext.imageUrl ? (
            <img
              src={ext.imageUrl}
              alt={ext.name}
              className="h-20 w-20 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1.5"
            />
          ) : (
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-[11px] text-slate-400">
              No image
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-base font-bold text-slate-900">{ext.name}</h3>
            <div className="grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
              <div>
                <span className="text-slate-400">Brand:</span>{' '}
                <span className="font-medium text-slate-800">
                  {ext.brand || 'Information unavailable'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Package Size:</span>{' '}
                <span className="font-medium text-slate-800">
                  {ext.quantityText || 'Information unavailable'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Category:</span>{' '}
                <span className="font-medium text-slate-800">
                  {t(`cat.${ext.category}`)}
                  {ext.rawCategories ? ` (${ext.rawCategories})` : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Country of Origin:</span>{' '}
                <span className="font-medium text-slate-800">
                  {ext.countries || ext.gs1Origin || 'Information unavailable'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Estimated Expiry & Recommended Storage Banner */}
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-950">
              <Calendar className="h-4 w-4 text-amber-700" />
              {ext.expirySource === 'encoded'
                ? 'Encoded Expiry Date'
                : 'Estimated Expiry Date'}
              :{' '}
              <span className="font-bold text-slate-900">
                {ext.estimatedExpiryDate || 'Check package label'}
              </span>
            </span>
            <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-amber-900">
              {t(`storage.${ext.storageCondition}`)}
              {ext.estimatedShelfLifeDays
                ? ` · ~${ext.estimatedShelfLifeDays} days typical shelf life`
                : ''}
            </span>
          </div>
          {ext.expirySource !== 'encoded' && (
            <p className="mt-1 text-[11px] text-amber-900/90">
              Retail barcodes do not encode batch expiry dates. Estimated from{' '}
              <strong>{t(`cat.${ext.category}`)}</strong> shelf life — adjust
              to match the printed Best Before / Use By date if different.
            </p>
          )}
        </div>

        {/* Ingredients, Allergens, Nutrition */}
        <div className="space-y-2.5 rounded-xl bg-white p-3.5 text-xs">
          <div>
            <div className="font-semibold text-slate-800">Ingredients</div>
            <p className="mt-0.5 leading-relaxed text-slate-600">
              {ext.ingredientsText || 'Information unavailable'}
            </p>
          </div>

          <div className="border-t border-slate-100 pt-2">
            <div className="font-semibold text-slate-800">Allergens</div>
            <p className="mt-0.5 text-slate-600">
              {ext.allergens || 'Information unavailable'}
            </p>
          </div>

          <div className="border-t border-slate-100 pt-2">
            <div className="font-semibold text-slate-800">
              Nutritional Information (per 100g / 100ml)
            </div>
            {nutr ? (
              <div className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-6">
                <div className="rounded-lg bg-slate-50 p-2 text-center">
                  <div className="text-[10px] text-slate-400">Energy</div>
                  <div className="font-semibold text-slate-800">
                    {nutr.energyKcal !== null && nutr.energyKcal !== undefined
                      ? `${nutr.energyKcal} kcal`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 text-center">
                  <div className="text-[10px] text-slate-400">Protein</div>
                  <div className="font-semibold text-slate-800">
                    {nutr.proteinsG !== null && nutr.proteinsG !== undefined
                      ? `${nutr.proteinsG}g`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 text-center">
                  <div className="text-[10px] text-slate-400">Carbs</div>
                  <div className="font-semibold text-slate-800">
                    {nutr.carbsG !== null && nutr.carbsG !== undefined
                      ? `${nutr.carbsG}g`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 text-center">
                  <div className="text-[10px] text-slate-400">Sugars</div>
                  <div className="font-semibold text-slate-800">
                    {nutr.sugarsG !== null && nutr.sugarsG !== undefined
                      ? `${nutr.sugarsG}g`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 text-center">
                  <div className="text-[10px] text-slate-400">Fat</div>
                  <div className="font-semibold text-slate-800">
                    {nutr.fatG !== null && nutr.fatG !== undefined
                      ? `${nutr.fatG}g`
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2 text-center">
                  <div className="text-[10px] text-slate-400">Salt</div>
                  <div className="font-semibold text-slate-800">
                    {nutr.saltG !== null && nutr.saltG !== undefined
                      ? `${nutr.saltG}g`
                      : 'N/A'}
                  </div>
                </div>
              </div>
            ) : (
              <p className="mt-0.5 text-slate-500">Information unavailable</p>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {t('scan.title')}
        </h1>
        <p className="mt-1 text-sm text-slate-500">{t('scan.subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Live Camera Scanner Card (Existing UI Preserved) */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {cameraState !== 'active' && cameraState !== 'starting' ? (
                <button
                  type="button"
                  onClick={() =>
                    void startScanner(facingMode, selectedDeviceId || undefined)
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
                >
                  <Camera className="h-4 w-4" />
                  {t('scan.start')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopScanner}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-rose-700"
                >
                  <CameraOff className="h-4 w-4" />
                  {t('scan.stop')}
                </button>
              )}

              <button
                type="button"
                onClick={handleSwitchCamera}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <SwitchCamera className="h-4 w-4" />
                {t('scan.switchCamera')}
              </button>

              {cameraState === 'active' && (
                <button
                  type="button"
                  onClick={() => void handleManualSnapshotScan()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Focus className="h-4 w-4" />
                  Scan Now
                </button>
              )}

              {videoDevices.length > 0 && (
                <select
                  aria-label="Select camera"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedDeviceId(id);
                    if (cameraState === 'active') {
                      void startScanner(facingMode, id);
                    }
                  }}
                  className="max-w-[180px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Auto Camera</option>
                  {videoDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {engineUsed && (
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                {engineUsed === 'native'
                  ? t('scan.engineNative')
                  : t('scan.engineZxing')}
              </span>
            )}
          </div>

          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-950">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />

            {cameraState === 'active' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-44 w-64 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)]">
                  <ScanLine className="absolute top-1/2 left-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 animate-pulse text-emerald-400" />
                </div>
              </div>
            )}

            {cameraState !== 'active' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center text-slate-300">
                {cameraState === 'starting' ? (
                  <>
                    <RefreshCw className="mb-3 h-8 w-8 animate-spin text-emerald-400" />
                    <p className="text-sm">{t('scan.cameraStarting')}</p>
                  </>
                ) : cameraState === 'error' ? (
                  <>
                    <AlertCircle className="mb-3 h-8 w-8 text-rose-400" />
                    <p className="max-w-md text-sm text-rose-200">
                      {cameraError}
                    </p>
                  </>
                ) : (
                  <>
                    <Camera className="mb-3 h-10 w-10 text-slate-500" />
                    <p className="max-w-sm text-sm text-slate-400">
                      {t('scan.cameraIdle')}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              {cameraState === 'active'
                ? `${t('scan.cameraActive')} (Frames: ${framesScanned})`
                : 'QR, EAN-13, EAN-8, UPC-A, UPC-E, CODE-128, CODE-39'}
            </span>
            <span>
              {cameraInfo ||
                `Cameras detected: ${videoDevices.length} · ${
                  facingMode === 'environment' ? 'Rear' : 'Front'
                }`}
            </span>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <h2 className="mb-2.5 text-sm font-semibold text-slate-900">
              {t('scan.manualTitle')}
            </h2>
            <form onSubmit={handleManualLookup} className="flex gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={t('scan.manualPlaceholder')}
                className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2 font-mono text-sm focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Search className="h-4 w-4" />
                {t('scan.manualBtn')}
              </button>
            </form>

            <div className="mt-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                <ImageUp className="h-4 w-4 text-emerald-600" />
                {t('scan.uploadImage')}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Product Retrieval & Inventory Details Panel */}
        <div
          ref={resultPanelRef}
          className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              {t('scan.detectedCode')} &amp; Product Details
            </h2>
            {detectedCode && cameraState !== 'active' && (
              <button
                type="button"
                onClick={() =>
                  void startScanner(facingMode, selectedDeviceId || undefined)
                }
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Scan Next
              </button>
            )}
          </div>

          {lookupError && (
            <div className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <div className="flex items-start gap-2">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{lookupError}</span>
              </div>
              {detectedCode && (
                <button
                  type="button"
                  onClick={() =>
                    void performInventoryLookup(
                      detectedCode,
                      detectedFormat || 'RETRY',
                      { forceRefresh: true },
                    )
                  }
                  className="shrink-0 font-semibold underline"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {quickSaveMessage && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              {quickSaveMessage}
            </div>
          )}

          {!detectedCode && !lookupLoading && (
            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
              <ScanLine className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
              <p className="text-sm font-medium text-slate-700">
                Scan a product barcode or QR code to retrieve verified product
                details from your inventory and Open Food Facts.
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Quick test:{' '}
                <button
                  type="button"
                  onClick={() =>
                    void performInventoryLookup('2000000000017', 'EAN_13')
                  }
                  className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  2000000000017
                </button>{' '}
                (inventory) ·{' '}
                <button
                  type="button"
                  onClick={() =>
                    void performInventoryLookup('3017620422003', 'EAN_13')
                  }
                  className="rounded bg-sky-50 px-1.5 py-0.5 font-mono font-semibold text-sky-700 hover:bg-sky-100"
                >
                  3017620422003
                </button>{' '}
                (Open Food Facts) ·{' '}
                <button
                  type="button"
                  onClick={() =>
                    void performInventoryLookup('8901491101837', 'EAN_13')
                  }
                  className="rounded bg-sky-50 px-1.5 py-0.5 font-mono font-semibold text-sky-700 hover:bg-sky-100"
                >
                  8901491101837
                </button>{' '}
                (Lay&apos;s)
              </p>
            </div>
          )}

          {detectedCode && (
            <div className="mt-4 space-y-4">
              {/* Detected Code Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <div>
                  <div className="text-xs font-medium text-emerald-800">
                    {t('scan.format')}: {detectedFormat}
                    {lookupResult?.gs1Origin
                      ? ` · ${lookupResult.gs1Origin}`
                      : ''}
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-bold break-all text-slate-900">
                    {lookupResult?.barcode || detectedCode}
                  </div>
                </div>
              </div>

                {lookupLoading && (
                <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
                  <RefreshCw className="h-4 w-4 animate-spin text-emerald-600" />
                  Retrieving product details from Inventory, Open Food Facts &amp;
                  UPCitemdb...
                </div>
              )}

              {/* Distinct Error / Non-Product Status Messages */}
              {lookupResult &&
                !lookupResult.found &&
                lookupResult.externalLookupStatus === 'invalid_barcode' && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                    <div className="font-bold">Invalid Barcode</div>
                    <p className="mt-1">
                      {lookupResult.externalError ||
                        'The scanned code is not a valid barcode.'}
                    </p>
                  </div>
                )}

              {lookupResult &&
                (lookupResult.externalLookupStatus === 'network_error' ||
                  lookupResult.externalLookupStatus === 'api_unavailable') && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                    <div className="flex items-start gap-2">
                      <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="font-bold">
                          {lookupResult.externalLookupStatus === 'network_error'
                            ? 'Internet Connection Failure'
                            : 'Open Food Facts API Unavailable'}
                        </div>
                        <p className="mt-0.5">
                          {lookupResult.externalError ||
                            'Unable to reach the external product database. This does not mean the product does not exist.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void performInventoryLookup(
                          detectedCode,
                          detectedFormat || 'RETRY',
                          { forceRefresh: true },
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry Lookup
                    </button>
                  </div>
                )}

              {/* QR URL / Unrelated QR Content */}
              {lookupResult?.qrAnalysis &&
                (lookupResult.externalLookupStatus === 'qr_url' ||
                  lookupResult.externalLookupStatus === 'qr_unrelated') && (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-slate-900">
                      <Sparkles className="h-4 w-4 text-emerald-600" />
                      Decoded QR Content
                    </div>
                    <p className="text-slate-600">
                      {lookupResult.qrAnalysis.explanation}
                    </p>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 font-mono break-all text-slate-800">
                      {lookupResult.qrAnalysis.decodedText}
                    </div>
                    {lookupResult.qrAnalysis.safeUrl && (
                      <a
                        href={lookupResult.qrAnalysis.safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Validated URL in New Tab
                      </a>
                    )}
                    {!showAddBatchForm && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowAddBatchForm(true)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Enter Product Manually Instead
                        </button>
                      </div>
                    )}
                  </div>
                )}

              {/* Product Not Found in Open Food Facts (only when API succeeded and confirmed status=0/404) */}
              {lookupResult &&
                !lookupResult.found &&
                lookupResult.externalLookupStatus === 'not_found' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
                    <div className="font-bold">
                      Product not found in database
                    </div>
                    <p className="mt-1 text-amber-900">
                      Barcode <span className="font-mono">{lookupResult.barcode}</span>{' '}
                      is not in your inventory or Open Food Facts. Use the
                      manual entry form below to enter product details and save
                      it to your inventory.
                    </p>
                  </div>
                )}

              {/* Externally Retrieved Product Information Section */}
              {lookupResult?.externalProduct &&
                renderExternalProductSection(lookupResult.externalProduct)}

              {/* Existing Inventory Batches Section */}
              {lookupResult?.found && lookupResult.matchingBatches.length > 0 && (
                <div className="space-y-3 rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      In Your Inventory ({lookupResult.matchingBatches.length}{' '}
                      {lookupResult.matchingBatches.length === 1
                        ? 'batch'
                        : 'batches'}
                      )
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddBatchForm((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      {showAddBatchForm
                        ? 'Hide Separate Batch Form'
                        : 'Add Separate Batch'}
                    </button>
                  </div>

                  {lookupResult.matchingBatches.map((batch) => (
                    <div
                      key={batch.id}
                      className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {batch.name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {t(`cat.${batch.category}`)} ·{' '}
                            {t(`storage.${batch.storageCondition}`)}
                          </div>
                        </div>
                        <ExpiryStatusBadge status={batch.expiryStatus} />
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-slate-400">Expiry:</span>{' '}
                          <strong className="text-slate-900">
                            {batch.expiryDate}
                          </strong>
                          <div className="text-[11px] text-slate-500">
                            {formatDaysLabel(batch.daysRemaining)}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-400">Qty:</span>{' '}
                          <strong className="text-slate-800">
                            {batch.quantity} {batch.unit}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400">Price:</span>{' '}
                          <strong className="text-emerald-700">
                            {formatINR(batch.purchasePrice)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400">Freshness:</span>{' '}
                          <strong className="text-slate-800">
                            {batch.prediction.freshnessScore}/100
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-800">
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          {t(batch.prediction.recommendedActionKey)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onViewProduct(batch)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          {t('inv.btn.view')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* User-Entered Inventory & Batch Form (clearly separated from external data) */}
              {lookupResult && showAddBatchForm && (
                <form
                  onSubmit={handleQuickSaveSubmit}
                  className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {lookupResult.found
                          ? 'Add Separate Inventory Batch'
                          : 'Add Product to Inventory'}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Enter your purchase date, expiry date, and price (₹).
                        Barcodes never encode retail price or batch expiry.
                      </p>
                    </div>
                  </div>

                  {duplicateWarning && (
                    <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                      <div className="flex items-start gap-2">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <span>{duplicateWarning}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void saveBatchToInventory(true)}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                      >
                        Confirm &amp; Add as Separate Batch Anyway
                      </button>
                    </div>
                  )}

                  {liveBatchFreshness && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800">
                          Batch Freshness Preview (from entered expiry date):{' '}
                          {liveBatchFreshness.prediction.freshnessScore}/100 ·{' '}
                          {formatDaysLabel(liveBatchFreshness.daysRemaining)}
                        </span>
                        <ExpiryStatusBadge
                          status={liveBatchFreshness.expiryStatus}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <RiskBadge
                          risk={liveBatchFreshness.prediction.riskLevel}
                          label={t(
                            `pred.level.${liveBatchFreshness.prediction.predictedFreshness}`,
                          )}
                        />
                        <span className="text-xs text-emerald-900">
                          {t(liveBatchFreshness.prediction.recommendedActionKey)}
                        </span>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t('inv.form.name')} *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Enter product name"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t('inv.form.category')}
                      </label>
                      <select
                        value={draftCategory}
                        onChange={(e) =>
                          handleDraftCategoryChange(
                            e.target.value as FoodCategory,
                          )
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                      >
                        {FOOD_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {t(`cat.${cat}`)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t('inv.form.storage')}
                      </label>
                      <select
                        value={draftStorage}
                        onChange={(e) =>
                          setDraftStorage(e.target.value as StorageCondition)
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                      >
                        {STORAGE_CONDITIONS.map((sc) => (
                          <option key={sc} value={sc}>
                            {t(`storage.${sc}`)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t('inv.form.quantity')} *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        value={draftQty}
                        onChange={(e) => setDraftQty(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Unit
                      </label>
                      <input
                        type="text"
                        value={draftUnit}
                        onChange={(e) => setDraftUnit(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Purchase Price (INR ₹) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        placeholder="Enter price in ₹"
                        value={draftPrice}
                        onChange={(e) => setDraftPrice(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t('inv.form.purchaseDate')} *
                      </label>
                      <input
                        type="date"
                        required
                        value={draftPurchaseDate}
                        onChange={(e) => setDraftPurchaseDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-700">
                        <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                        {t('inv.form.expiryDate')} *
                      </label>
                      <input
                        type="date"
                        required
                        value={draftExpiry}
                        onChange={(e) => setDraftExpiry(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t('inv.form.notes')}
                    </label>
                    <input
                      type="text"
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                      placeholder="Optional storage or batch notes"
                      className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={
                        quickSaving ||
                        !draftName.trim() ||
                        !draftExpiry ||
                        draftPrice === ''
                      }
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Save className="h-4 w-4" />
                      {quickSaving
                        ? 'Saving...'
                        : lookupResult.found
                          ? 'Save as Separate Batch'
                          : 'Add to Inventory'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onAddProductWithBarcode(
                          lookupResult.barcode || detectedCode,
                          {
                            name: draftName,
                            category: draftCategory,
                            quantity: Number(draftQty) || 1,
                            unit: draftUnit,
                            storageCondition: draftStorage,
                            purchaseDate: draftPurchaseDate,
                            expiryDate: draftExpiry || undefined,
                            purchasePrice:
                              draftPrice !== '' ? Number(draftPrice) : undefined,
                            barcode: lookupResult.barcode || detectedCode,
                            notes: draftNotes || undefined,
                          },
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="h-4 w-4" />
                      Open Modal
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
