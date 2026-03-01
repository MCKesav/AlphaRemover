import { useState, useCallback, useRef, useEffect } from "react";

// --- Types ---
type ImageData = {
  url: string;
  file: File;
  width: number;
  height: number;
};

type ProcessingState = "idle" | "processing" | "done" | "error";

type BatchMode = "single" | "batch-3x4k" | "batch-5x2k" | "batch-10x1080";

type BatchResult = {
  url: string;
  name: string;
  width: number;
  height: number;
};

// --- Batch Configuration ---
const BATCH_CONFIGS = {
  single: { pairs: 1, maxDimension: 4096, maxFileSize: 25 * 1024 * 1024, label: "Single Image (4K)" },
  "batch-3x4k": { pairs: 3, maxDimension: 4096, maxFileSize: 25 * 1024 * 1024, label: "3 Pairs (4K)" },
  "batch-5x2k": { pairs: 5, maxDimension: 2048, maxFileSize: 10 * 1024 * 1024, label: "5 Pairs (2K)" },
  "batch-10x1080": { pairs: 10, maxDimension: 1920, maxFileSize: 7 * 1024 * 1024, label: "10 Pairs (1080p)" },
} as const;

// --- High-Quality Multi-Step Downscale ---
// Uses mipmapping approach: halve repeatedly until within 2x of target,
// then final resize with imageSmoothingQuality: 'high' (browser Lanczos).
// This prevents aliasing and preserves detail far better than a single resize.
function highQualityDownscale(img: HTMLImageElement, maxDim: number): { canvas: HTMLCanvasElement; width: number; height: number } {
  let { width, height } = img;

  // Calculate target dimensions maintaining aspect ratio
  if (width <= maxDim && height <= maxDim) {
    // No scaling needed
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return { canvas: c, width, height };
  }

  const scale = maxDim / Math.max(width, height);
  const targetW = Math.round(width * scale);
  const targetH = Math.round(height * scale);

  // Multi-step halving (mipmapping)
  // Each step halves the image — this is equivalent to area averaging
  // for 2x reduction, which is mathematically optimal per Nyquist
  let currentCanvas = document.createElement("canvas");
  currentCanvas.width = width;
  currentCanvas.height = height;
  let ctx = currentCanvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);

  let currentW = width;
  let currentH = height;

  // Halve until we're within 2x of target
  while (currentW > targetW * 2 || currentH > targetH * 2) {
    const halfW = Math.max(Math.round(currentW / 2), targetW);
    const halfH = Math.max(Math.round(currentH / 2), targetH);

    const nextCanvas = document.createElement("canvas");
    nextCanvas.width = halfW;
    nextCanvas.height = halfH;
    const nextCtx = nextCanvas.getContext("2d")!;

    // Use high quality for each halving step
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = "high";
    nextCtx.drawImage(currentCanvas, 0, 0, halfW, halfH);

    currentCanvas = nextCanvas;
    currentW = halfW;
    currentH = halfH;
  }

  // Final step: resize to exact target using browser's best interpolation
  // (imageSmoothingQuality: 'high' uses Lanczos in Chrome/Edge, similar in Firefox)
  if (currentW !== targetW || currentH !== targetH) {
    const finalCanvas = document.createElement("canvas");
    finalCanvas.width = targetW;
    finalCanvas.height = targetH;
    const finalCtx = finalCanvas.getContext("2d")!;
    finalCtx.imageSmoothingEnabled = true;
    finalCtx.imageSmoothingQuality = "high";
    finalCtx.drawImage(currentCanvas, 0, 0, targetW, targetH);
    return { canvas: finalCanvas, width: targetW, height: targetH };
  }

  return { canvas: currentCanvas, width: currentW, height: currentH };
}

export const HERO_SAMPLES = [
  {
    white: "/sample-white.png",
    black: "/sample-black.png",
    result: "/sample-result.png",
  },
  {
    white: "/sample-white-2.png",
    black: "/sample-black-2.png",
    result: "/sample-result-2.png",
  }
];

// Optimized WebP previews for fast hero section loading (~6-9 KB each vs 5-11 MB originals)
const HERO_SAMPLE_PREVIEWS = [
  {
    white: "/sample-white-preview.webp",
    black: "/sample-black-preview.webp",
    result: "/sample-result-preview.webp",
  },
  {
    white: "/sample-white-2-preview.webp",
    black: "/sample-black-2-preview.webp",
    result: "/sample-result-2-preview.webp",
  }
];

interface SamplePreviewProps {
  onTest: (whiteUrl: string, blackUrl: string) => void;
  sampleIndex: number;
}

function SamplePreview({ onTest, sampleIndex }: SamplePreviewProps) {
  const sample = HERO_SAMPLES[sampleIndex];
  const preview = HERO_SAMPLE_PREVIEWS[sampleIndex];

  return (
    <div className="flex justify-center mb-16">
      <div className="group relative inline-flex flex-col md:flex-row gap-8 p-8 bg-white border border-obsidian/5 rounded-[2rem] shadow-2xl shadow-obsidian/5 hover:shadow-3xl hover:shadow-violet/10 transition-all duration-500 transform hover:-translate-y-2">

        {/* White Input */}
        <div className="flex flex-col items-center group/item transition-transform duration-300 hover:-translate-y-1">
          <div className="w-80 h-64 md:w-96 md:h-72 rounded-2xl overflow-hidden border border-obsidian/10 bg-white shadow-sm flex items-center justify-center p-4 relative transition-shadow duration-300 group-hover/item:shadow-md">
            <span className="absolute top-4 left-4 text-[11px] font-bold text-obsidian/40 uppercase tracking-widest bg-white/90 backdrop-blur-sm px-3 py-1.5 rounded-lg border border-obsidian/5 z-10 shadow-sm">Input 1</span>
            <img src={preview.white} alt="White Background Input" className="w-full h-full object-contain" loading="lazy" />

            {/* Floating Label */}
            <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full bg-white/90 backdrop-blur-sm border border-obsidian/10 shadow-lg shadow-obsidian/5 z-20">
              <span className="w-2.5 h-2.5 rounded-full border border-obsidian/10 bg-white shadow-sm" />
              <span className="text-sm font-bold text-obsidian/80 tracking-tight">White BG</span>
            </div>
          </div>
        </div>

        {/* Black Input */}
        <div className="flex flex-col items-center group/item transition-transform duration-300 hover:-translate-y-1 delay-75">
          <div className="w-80 h-64 md:w-96 md:h-72 rounded-2xl overflow-hidden border border-obsidian/10 bg-black shadow-sm flex items-center justify-center p-4 relative transition-shadow duration-300 group-hover/item:shadow-md">
            <span className="absolute top-4 left-4 text-[11px] font-bold text-white/40 uppercase tracking-widest bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/5 z-10 shadow-sm">Input 2</span>
            <img src={preview.black} alt="Black Background Input" className="w-full h-full object-contain" loading="lazy" />

            {/* Floating Label */}
            <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 backdrop-blur-md border border-white/10 shadow-lg shadow-black/20 z-20">
              <span className="w-2.5 h-2.5 rounded-full border border-white/10 bg-black shadow-sm" />
              <span className="text-sm font-bold text-white/90 tracking-tight">Black BG</span>
            </div>
          </div>
        </div>

        {/* Arrow */}
        <div className="hidden md:flex items-center justify-center text-obsidian/10 w-12">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="M12 5l7 7-7 7" /></svg>
        </div>

        {/* Result */}
        <div className="flex flex-col items-center relative group/result transition-transform duration-300 hover:-translate-y-1 delay-150">
          <div className="absolute -top-5 -right-5 z-20 pointer-events-none">
            <span className="flex h-10 w-10 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet opacity-30"></span>
              <span className="relative inline-flex rounded-full h-10 w-10 bg-violet shadow-lg shadow-violet/30 items-center justify-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
              </span>
            </span>
          </div>
          <div className="w-80 h-64 md:w-96 md:h-72 rounded-2xl overflow-hidden border-2 border-violet/10 checkerboard shadow-xl shadow-violet/5 flex items-center justify-center p-4 relative group-hover/result:border-violet/30 transition-all duration-300 bg-white">
            <span className="absolute top-4 left-4 text-[11px] font-bold text-violet bg-white/90 backdrop-blur-sm px-3 py-1.5 rounded-lg border border-violet/10 z-10 shadow-sm shadow-violet/5">Extracted</span>
            <img src={preview.result} alt="Extracted Alpha" className="w-full h-full object-contain" loading="lazy" />

            {/* Floating Label */}
            <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 flex items-center gap-2 px-4 py-2 rounded-full bg-violet/10 backdrop-blur-sm border border-violet/20 shadow-lg shadow-violet/10 z-20">
              <span className="w-2.5 h-2.5 rounded-full bg-violet shadow-sm shadow-violet/20" />
              <span className="text-sm font-bold text-violet tracking-tight">Transparent Alpha</span>
            </div>
          </div>
        </div>

        {/* Hover Overlay */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-500 bg-white/40 backdrop-blur-[2px] rounded-[2rem] z-30">
          <div className="flex flex-row gap-4 pointer-events-auto transform translate-y-4 group-hover:translate-y-0 transition-all duration-300">
            {/* Test Button */}
            <button
              onClick={() => onTest(sample.white, sample.black)}
              className="bg-obsidian text-white font-bold px-6 py-3 rounded-xl shadow-2xl shadow-obsidian/20 hover:scale-105 active:scale-95 transition-all duration-200 flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <span>Test Samples</span>
              <div className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
              </div>
            </button>

            {/* Upload Button */}
            <a
              href="#extract"
              className="bg-white text-obsidian font-bold px-6 py-3 rounded-xl shadow-xl shadow-obsidian/10 hover:shadow-2xl hover:scale-105 active:scale-95 transition-all duration-200 flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <span>Upload Own</span>
              <div className="w-5 h-5 rounded-full bg-obsidian/10 flex items-center justify-center">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg>
              </div>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export function App() {
  // --- State ---
  const [batchMode, setBatchMode] = useState<BatchMode>("single");
  const [whiteImages, setWhiteImages] = useState<ImageData[]>([]);
  const [blackImages, setBlackImages] = useState<ImageData[]>([]);
  const [batchResults, setBatchResults] = useState<BatchResult[]>([]);
  const [resultUrl, setResultUrl] = useState<string | null>(null);

  // Hero Sample State
  const [heroSampleIndex] = useState(() => {
    const stored = localStorage.getItem("heroSampleIndex");
    return stored ? (parseInt(stored) + 1) % HERO_SAMPLES.length : 0;
  });

  useEffect(() => {
    localStorage.setItem("heroSampleIndex", heroSampleIndex.toString());
  }, [heroSampleIndex]);
  const [processingState, setProcessingState] = useState<ProcessingState>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [progress, setProgress] = useState(0);
  const [currentPairIndex, setCurrentPairIndex] = useState(0);

  // Preview Controls
  const [previewBg, setPreviewBg] = useState<"checker" | "white" | "black" | "color">("checker");
  const [customColor, setCustomColor] = useState("#FF6B6B");

  // UI State
  const [dragOverWhite, setDragOverWhite] = useState(false);
  const [dragOverBlack, setDragOverBlack] = useState(false);
  const [autoScaleDown, setAutoScaleDown] = useState(true);
  const resultSectionRef = useRef<HTMLDivElement>(null);
  const [resultDimensions, setResultDimensions] = useState({ w: 0, h: 0 });
  const [fileSize, setFileSize] = useState("");

  // --- Helpers ---
  const config = BATCH_CONFIGS[batchMode];
  const isBatchMode = batchMode !== "single";
  const whiteImage = whiteImages[0] || null;
  const blackImage = blackImages[0] || null;

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(2) + " MB";
  };

  const validateFile = (file: File): string | null => {
    if (file.size > config.maxFileSize) {
      return `File too large (${formatBytes(file.size)}). Maximum is ${formatBytes(config.maxFileSize)}.`;
    }
    if (!file.type.startsWith("image/")) {
      return "Invalid file type. Please upload an image (PNG, JPG, WebP).";
    }
    return null;
  };

  const validateDimensions = (width: number, height: number): string | null => {
    if (width > config.maxDimension || height > config.maxDimension) {
      return `Image too large (${width}×${height}). Maximum dimension is ${config.maxDimension}px.`;
    }
    return null;
  };

  // Scale down an <img> element and return a new blob URL + dimensions
  const scaleDownImage = (img: HTMLImageElement): { url: string; width: number; height: number } => {
    const { canvas, width, height } = highQualityDownscale(img, config.maxDimension);
    const url = canvas.toDataURL("image/png");
    return { url, width, height };
  };

  const needsScaling = (width: number, height: number) =>
    width > config.maxDimension || height > config.maxDimension;

  const loadImage = useCallback(
    (file: File, setter: (img: ImageData) => void) => {
      const fileError = validateFile(file);
      if (fileError) {
        setErrorMsg(fileError);
        setProcessingState("error");
        return;
      }

      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        if (needsScaling(img.width, img.height)) {
          if (autoScaleDown) {
            // Auto scale down using high-quality multi-step resize
            const scaled = scaleDownImage(img);
            URL.revokeObjectURL(url);
            setter({ url: scaled.url, file, width: scaled.width, height: scaled.height });
          } else {
            const dimError = validateDimensions(img.width, img.height);
            if (dimError) {
              URL.revokeObjectURL(url);
              setErrorMsg(dimError);
              setProcessingState("error");
              return;
            }
            setter({ url, file, width: img.width, height: img.height });
          }
        } else {
          setter({ url, file, width: img.width, height: img.height });
        }
      };
      img.src = url;
    },
    [config.maxFileSize, config.maxDimension, autoScaleDown]
  );

  const loadMultipleImages = useCallback(
    (files: FileList, setter: (imgs: ImageData[]) => void) => {
      const fileArray = Array.from(files).slice(0, config.pairs);
      const loaded: ImageData[] = [];

      fileArray.forEach((file) => {
        const fileError = validateFile(file);
        if (fileError) {
          setErrorMsg(fileError);
          setProcessingState("error");
          return;
        }

        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          if (needsScaling(img.width, img.height)) {
            if (autoScaleDown) {
              const scaled = scaleDownImage(img);
              URL.revokeObjectURL(url);
              loaded.push({ url: scaled.url, file, width: scaled.width, height: scaled.height });
            } else {
              const dimError = validateDimensions(img.width, img.height);
              if (dimError) {
                URL.revokeObjectURL(url);
                setErrorMsg(dimError);
                setProcessingState("error");
                return;
              }
              loaded.push({ url, file, width: img.width, height: img.height });
            }
          } else {
            loaded.push({ url, file, width: img.width, height: img.height });
          }
          if (loaded.length === fileArray.length) {
            setter(loaded);
          }
        };
        img.src = url;
      });
    },
    [config.pairs, config.maxFileSize, config.maxDimension, autoScaleDown]
  );

  const handleDrop = useCallback(
    (
      e: React.DragEvent,
      setter: ((img: ImageData) => void) | ((imgs: ImageData[]) => void),
      setDrag: (v: boolean) => void,
      isMultiple: boolean = false
    ) => {
      e.preventDefault();
      setDrag(false);
      if (isMultiple) {
        loadMultipleImages(e.dataTransfer.files, setter as (imgs: ImageData[]) => void);
      } else {
        const file = e.dataTransfer.files[0];
        if (file) {
          loadImage(file, setter as (img: ImageData) => void);
        }
      }
    },
    [loadImage, loadMultipleImages]
  );

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>, setter: ((img: ImageData) => void) | ((imgs: ImageData[]) => void), isMultiple: boolean = false) => {
      if (isMultiple && e.target.files) {
        loadMultipleImages(e.target.files, setter as (imgs: ImageData[]) => void);
      } else {
        const file = e.target.files?.[0];
        if (file) {
          loadImage(file, setter as (img: ImageData) => void);
        }
      }
    },
    [loadImage, loadMultipleImages]
  );

  // --- Core Logic: Per-Channel Alpha Extraction (Compositing Equation) ---
  // α = 1 − (C_white − C_black) / 255
  // Computed per channel. We take min(αR, αG, αB) to prevent halos.
  // Color is recovered via: F = C_black / α

  const extractMatte = useCallback(() => {
    if (!whiteImage || !blackImage) return;

    // 1. Validation
    if (whiteImage.width !== blackImage.width || whiteImage.height !== blackImage.height) {
      setErrorMsg(
        `Dimension mismatch! White: ${whiteImage.width}×${whiteImage.height}, Black: ${blackImage.width}×${blackImage.height}. Images must be identical size.`
      );
      setProcessingState("error");
      return;
    }

    setProcessingState("processing");
    setProgress(10);
    setErrorMsg("");

    const w = whiteImage.width;
    const h = whiteImage.height;

    // 2. Setup Canvas
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    const imgWhite = new Image();
    const imgBlack = new Image();

    imgWhite.crossOrigin = "anonymous";
    imgBlack.crossOrigin = "anonymous";

    let loadedCount = 0;

    const onBothLoaded = () => {
      loadedCount++;
      if (loadedCount < 2) return;

      setTimeout(() => {
        try {
          // Draw White Image & get pixel data
          ctx.drawImage(imgWhite, 0, 0);
          const whiteData = ctx.getImageData(0, 0, w, h).data;

          // Draw Black Image & get pixel data
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(imgBlack, 0, 0);
          const blackData = ctx.getImageData(0, 0, w, h).data;

          // Prepare Result Buffer
          const resultImageData = ctx.createImageData(w, h);
          const resultData = resultImageData.data;

          // --- CORRECT PER-CHANNEL ALPHA COMPUTATION ---
          const totalPixels = w * h;

          for (let i = 0; i < totalPixels; i++) {
            const idx = i * 4;

            const rW = whiteData[idx];
            const gW = whiteData[idx + 1];
            const bW = whiteData[idx + 2];

            const rB = blackData[idx];
            const gB = blackData[idx + 1];
            const bB = blackData[idx + 2];

            // Per-channel alpha from compositing equation:
            // α = 1 − (C_white − C_black) / 255
            const alphaR = 1 - (rW - rB) / 255;
            const alphaG = 1 - (gW - gB) / 255;
            const alphaB = 1 - (bW - bB) / 255;

            // Take minimum alpha (most conservative) to prevent halos
            // Channel noise can cause slight overestimation; min prevents artifacts
            let alpha = Math.min(alphaR, alphaG, alphaB);

            // Clamp to valid 0-1 range
            alpha = Math.max(0, Math.min(1, alpha));

            // Foreground color recovery: F = C_black / α
            let r = 0, g = 0, b = 0;

            if (alpha > 0.001) {
              // Safe division — avoid divide-by-zero noise
              r = rB / alpha;
              g = gB / alpha;
              b = bB / alpha;
            }

            resultData[idx] = Math.max(0, Math.min(255, Math.round(r)));
            resultData[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
            resultData[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
            resultData[idx + 3] = Math.round(alpha * 255);
          }

          setProgress(90);

          // 3. Finalize
          ctx.putImageData(resultImageData, 0, 0);

          canvas.toBlob((blob) => {
            if (blob) {
              const url = URL.createObjectURL(blob);
              setResultUrl(url);
              setResultDimensions({ w, h });
              setFileSize(formatBytes(blob.size));
              setProcessingState("done");
              setProgress(100);

              setTimeout(() => {
                resultSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }, 100);
            }
          }, "image/png");

        } catch (err) {
          console.error(err);
          setErrorMsg("Failed to process images. Ensure they are valid image files.");
          setProcessingState("error");
        }
      }, 50);
    };

    imgWhite.onload = onBothLoaded;
    imgBlack.onload = onBothLoaded;
    imgWhite.src = whiteImage.url;
    imgBlack.src = blackImage.url;
  }, [whiteImage, blackImage]);

  const [downloadFormat, setDownloadFormat] = useState<"png" | "webp" | "webp-lossy">("png");

  const convertAndDownload = async (url: string, filename: string) => {
    const img = new Image();
    img.src = url;
    await new Promise((resolve) => (img.onload = resolve));

    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);

    let mimeType = "image/png";
    let quality = undefined;
    let ext = "png";

    if (downloadFormat === "webp") {
      mimeType = "image/webp";
      quality = 1.0; // Lossless-like
      ext = "webp";
    } else if (downloadFormat === "webp-lossy") {
      mimeType = "image/webp";
      quality = 0.85; // High quality lossy
      ext = "webp";
    }

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = `${filename.replace(/\.[^/.]+$/, "")}.${ext}`;
        a.click();
        URL.revokeObjectURL(blobUrl);
      },
      mimeType,
      quality
    );
  };

  const downloadResult = () => {
    if (!resultUrl) return;
    convertAndDownload(resultUrl, "extracted-alpha.png");
  };

  const downloadBatchResults = async () => {
    // Sequential download to avoid browser throttling
    for (const result of batchResults) {
      await convertAndDownload(result.url, result.name);
      await new Promise((resolve) => setTimeout(resolve, 300)); // Small delay
    }
  };


  const reset = () => {
    setWhiteImages([]);
    setBlackImages([]);
    setResultUrl(null);
    setBatchResults([]);
    setProcessingState("idle");
    setProgress(0);
    setCurrentPairIndex(0);
    setErrorMsg("");
  };

  const bothReady = isBatchMode
    ? (whiteImages.length > 0 && blackImages.length > 0)
    : (whiteImage && blackImage);

  // --- Test Sample Logic ---
  const loadSampleImages = async (whiteUrl: string, blackUrl: string) => {
    try {
      // Don't set "processing" here. Let the useEffect detect the new images
      // and trigger extraction automatically when it sees bothReady is true.

      // Load both images
      const [whiteBlob, blackBlob] = await Promise.all([
        fetch(whiteUrl).then(res => res.blob()),
        fetch(blackUrl).then(res => res.blob())
      ]);

      const whiteFile = new File([whiteBlob], "sample-white.png", { type: "image/png" });
      const blackFile = new File([blackBlob], "sample-black.png", { type: "image/png" });

      const whiteImg = new Image();
      const blackImg = new Image();

      whiteImg.src = URL.createObjectURL(whiteBlob);
      blackImg.src = URL.createObjectURL(blackBlob);

      await Promise.all([
        new Promise(resolve => whiteImg.onload = resolve),
        new Promise(resolve => blackImg.onload = resolve)
      ]);

      setWhiteImages([{
        url: whiteImg.src,
        file: whiteFile,
        width: whiteImg.width,
        height: whiteImg.height
      }]);

      setBlackImages([{
        url: blackImg.src,
        file: blackFile,
        width: blackImg.width,
        height: blackImg.height
      }]);

      // Scroll to extractor
      setTimeout(() => {
        const uploadSection = document.getElementById("extract");
        uploadSection?.scrollIntoView({ behavior: "smooth" });
      }, 100);

    } catch (err) {
      console.error("Failed to load samples:", err);
      setProcessingState("error");
      setErrorMsg("Failed to load sample images.");
    }
  };

  // Auto-process when both images are ready
  useEffect(() => {
    if (bothReady && processingState === "idle") {
      const timer = setTimeout(() => {
        extractMatte();
      }, 500);
      return () => clearTimeout(timer);
    }
    // Added 'bothReady' as dependency to trigger auto-process after loadSampleImages updates state
  }, [bothReady, processingState, extractMatte]);

  // --- Render ---
  return (
    <div className="min-h-screen bg-cloud font-serif">
      {/* Nav */}
      <nav aria-label="Main navigation" className="fixed top-0 left-0 right-0 z-50 bg-cloud/80 backdrop-blur-md border-b border-obsidian/5">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center">
              <img src="/alpharemover-logo-opt.webp" alt="AlphaRemover — Free pixel-perfect background removal tool" className="w-full h-full object-contain" fetchPriority="high" width="40" height="40" />
            </div>
            <span className="font-bold text-obsidian tracking-tight text-lg">AlphaRemover</span>
          </div>

          <div className="hidden md:flex items-center gap-8">
            <a href="#how-it-works" className="text-sm font-medium text-obsidian/60 hover:text-obsidian transition-colors">How It Works</a>
            <a href="#features" className="text-sm font-medium text-obsidian/60 hover:text-obsidian transition-colors">Features</a>
            <a href="#faq" className="text-sm font-medium text-obsidian/60 hover:text-obsidian transition-colors">FAQ</a>
            <a href="#extract" className="text-sm font-medium text-obsidian/60 hover:text-obsidian transition-colors">Extract</a>
          </div>
        </div>
      </nav>

      <main>
      {/* Hero */}
      <section aria-label="Hero" className="pt-32 pb-20 px-6">
        <div className="max-w-7xl mx-auto text-center animate-fade-in-up">
          <div className="max-w-4xl mx-auto">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-violet/8 text-violet text-sm font-semibold mb-8 border border-violet/10">
              <span className="w-2 h-2 rounded-full bg-violet animate-pulse" />
              Pixel-Perfect Image Transparency
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-obsidian leading-tight tracking-tight mb-6">
              Remove Background with
              <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-violet to-violet-dark">Pixel-Perfect Transparency</span>
            </h1>

            <p className="text-lg sm:text-xl text-obsidian/60 max-w-2xl mx-auto mb-10 leading-relaxed">
              Extract mathematically accurate alpha channels directly in your browser — no AI artifacts, no cloud uploads, no watermarks.
            </p>
          </div>

          {/* Sample UI Preview */}
          <SamplePreview onTest={loadSampleImages} sampleIndex={heroSampleIndex} />

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-12">
            <button
              onClick={() => {
                const sample = HERO_SAMPLES[heroSampleIndex];
                loadSampleImages(sample.white, sample.black);
              }}
              className="inline-flex items-center gap-2 px-8 py-4 bg-violet hover:bg-violet-hover text-white rounded-xl font-bold text-lg transition-all duration-200 shadow-xl shadow-violet/20 hover:shadow-2xl hover:shadow-violet/30 hover:-translate-y-1"
            >
              Test Samples
              <div className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
              </div>
            </button>
            <a
              href="#extract"
              className="inline-flex items-center gap-2 px-8 py-4 bg-white hover:bg-obsidian/5 text-obsidian rounded-xl font-bold text-lg transition-all duration-200 border border-obsidian/10 hover:border-obsidian/20"
            >
              Upload Own
              <div className="w-5 h-5 rounded-full bg-obsidian/10 flex items-center justify-center">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg>
              </div>
            </a>
          </div>

          {/* Trust Signals */}
          <div className="flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm font-medium text-obsidian/50">
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
              100% Client-Side Processing
            </div>
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></svg>
              Deterministic Pixel Math
            </div>
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
              Instant Browser Rendering
            </div>
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2.69l5.74 5.88-5.74 5.88-5.74-5.88z" /><path d="M2 22h20" /></svg>
              Preserves Glass, Hair & Smoke
            </div>
            <div className="flex items-center gap-2">
              <svg className="w-4 h-4 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" /></svg>
              No Watermarks
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="py-20 px-6 bg-white/50 border-y border-obsidian/5">
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h2 className="text-3xl font-bold text-obsidian mb-6 tracking-tight">
              How AlphaRemover Works
            </h2>
            <p className="text-lg text-obsidian/60 leading-relaxed">
              AlphaRemover extracts true transparency by solving the compositing equation per pixel — not by guessing object boundaries.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {[
              {
                step: "01",
                title: "Load Inputs",
                desc: "We analyze the RGB values of the image on White (Cw) and on Black (Cb) per pixel.",
                iconBg: "bg-white border border-obsidian/10",
              },
              {
                step: "02",
                title: "Per-Channel Alpha",
                desc: "From compositing: α = 1 − (Cw − Cb) / 255, computed independently for R, G, B. We take min(αR, αG, αB) to prevent halos.",
                iconBg: "bg-obsidian",
              },
              {
                step: "03",
                title: "Recover Color",
                desc: "Original foreground: F = Cb / α. All values clamped, with safe division when α ≈ 0.",
                iconBg: "checkerboard",
              },
            ].map((item, i) => (
              <div
                key={i}
                className="bg-white rounded-2xl p-8 border border-obsidian/5 shadow-sm hover:shadow-md transition-all duration-300"
              >
                <div
                  className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 ${item.iconBg}`}
                >
                  <span className="w-5 h-5 rounded-full bg-violet shadow-md shadow-violet/30" />
                </div>
                <div className="text-xs font-bold text-violet/40 mb-2">{item.step}</div>
                <h3 className="font-bold text-obsidian text-lg mb-2">{item.title}</h3>
                <p className="text-obsidian/60 text-sm leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 bg-white rounded-2xl p-6 border border-obsidian/5 max-w-2xl mx-auto">
            <div className="text-center">
              <p className="text-xs uppercase tracking-widest text-slate-acc font-semibold mb-3">Core Formula</p>
              <div className="font-mono text-obsidian bg-cloud rounded-xl px-6 py-4 inline-block text-sm sm:text-base">
                <span className="text-violet font-bold">α</span> = 1 − (
                <span className="text-obsidian/50">C<sub>white</sub></span> −{" "}
                <span className="text-obsidian/50">C<sub>black</sub></span>
                ) / 255
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features - Grid Section */}
      <section id="features" className="py-20 px-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-3xl font-bold text-center text-obsidian mb-12 tracking-tight">Features</h2>
          <div className="grid md:grid-cols-3 gap-6">
            <div className="bg-obsidian/[0.02] p-6 rounded-2xl border border-obsidian/5 hover:bg-white transition-colors">
              <h3 className="text-sm font-bold text-obsidian/40 uppercase tracking-widest mb-2">Privacy</h3>
              <p className="text-2xl font-bold text-obsidian">Client-Side</p>
            </div>
            <div className="bg-obsidian/[0.02] p-6 rounded-2xl border border-obsidian/5 hover:bg-white transition-colors">
              <h3 className="text-sm font-bold text-obsidian/40 uppercase tracking-widest mb-2">Precision</h3>
              <p className="text-2xl font-bold text-obsidian">Per-Channel</p>
            </div>
            <div className="bg-obsidian/[0.02] p-6 rounded-2xl border border-obsidian/5 hover:bg-white transition-colors">
              <h3 className="text-sm font-bold text-obsidian/40 uppercase tracking-widest mb-2">Workflow</h3>
              <p className="text-2xl font-bold text-obsidian">Batch Mode</p>
            </div>
            <div className="bg-obsidian/[0.02] p-6 rounded-2xl border border-obsidian/5 hover:bg-white transition-colors">
              <h3 className="text-sm font-bold text-obsidian/40 uppercase tracking-widest mb-2">Optimization</h3>
              <p className="text-2xl font-bold text-obsidian">Auto Resize</p>
            </div>
            <div className="bg-obsidian/[0.02] p-6 rounded-2xl border border-obsidian/5 hover:bg-white transition-colors">
              <h3 className="text-sm font-bold text-obsidian/40 uppercase tracking-widest mb-2">Preview</h3>
              <p className="text-2xl font-bold text-obsidian">Live View</p>
            </div>
            <div className="bg-obsidian/[0.02] p-6 rounded-2xl border border-obsidian/5 hover:bg-white transition-colors">
              <h3 className="text-sm font-bold text-obsidian/40 uppercase tracking-widest mb-2">Cost</h3>
              <p className="text-2xl font-bold text-obsidian">Free</p>
            </div>
          </div>
        </div>
      </section>

      {/* Why Choose AlphaRemover */}
      <section id="why" className="py-20 px-6 bg-obsidian text-white">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-3xl font-bold text-center text-white mb-16 tracking-tight">Why Choose AlphaRemover?</h2>
          <div className="grid md:grid-cols-2 gap-12">
            <div>
              <div className="flex items-center gap-3 mb-4 text-red-400">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                <h3 className="font-bold text-lg">The Problem with AI</h3>
              </div>
              <p className="text-white/70 leading-relaxed text-lg">
                Most tools use AI object detection which fails on semi-transparent objects, produces jagged edges, and requires uploading your private images to a server.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-3 mb-4 text-green-400">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>
                <h3 className="font-bold text-lg">The AlphaRemover Solution</h3>
              </div>
              <p className="text-white/90 leading-relaxed text-lg">
                We use deterministic per-pixel math. This preserves complex transparency (shadows, reflections) and runs entirely in your browser. <span className="text-white font-bold">Your images never leave your device.</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Comparisons */}
      <section id="comparison" className="py-20 px-6 bg-white border-y border-obsidian/5">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-3xl font-bold text-center text-obsidian mb-12 tracking-tight">AlphaRemover vs AI</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr>
                  <th className="py-4 px-6 text-sm font-bold text-obsidian/40 uppercase tracking-widest">Feature</th>
                  <th className="py-4 px-6 text-lg font-bold text-obsidian">AlphaRemover</th>
                  <th className="py-4 px-6 text-lg font-bold text-obsidian/40">AI Removers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian/5">
                {[
                  { label: "Prevents AI Guessing", alpha: true, ai: false },
                  { label: "Preserves Semi-Transparency", alpha: true, ai: false },
                  { label: "Works Locally", alpha: true, ai: false },
                  { label: "Pixel-Level Control", alpha: true, ai: false },
                  { label: "No Cloud Uploads", alpha: true, ai: false },
                ].map((row, i) => (
                  <tr key={i} className="hover:bg-obsidian/[0.02]">
                    <td className="py-4 px-6 font-medium text-obsidian/80">{row.label}</td>
                    <td className="py-4 px-6">
                      {row.alpha
                        ? <><svg aria-hidden="true" className="w-6 h-6 text-green-500 bg-green-100 rounded p-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg><span className="sr-only">Yes</span></>
                        : <><svg aria-hidden="true" className="w-6 h-6 text-red-500 bg-red-100 rounded p-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg><span className="sr-only">No</span></>
                      }
                    </td>
                    <td className="py-4 px-6">
                      {row.ai
                        ? <><svg aria-hidden="true" className="w-6 h-6 text-green-500/50 bg-green-100/50 rounded p-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg><span className="sr-only">Yes</span></>
                        : <><svg aria-hidden="true" className="w-6 h-6 text-red-500/50 bg-red-100/50 rounded p-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg><span className="sr-only">No</span></>
                      }
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Who Is It For */}
      <section id="who-is-it-for" className="py-20 px-6 bg-obsidian/[0.02]">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col md:flex-row gap-12 items-center">
            <div className="md:w-1/2">
              <h2 className="text-3xl font-bold text-obsidian mb-6 tracking-tight">Built for Professionals Who Need Precision</h2>
              <p className="text-lg text-obsidian/60 mb-8 leading-relaxed">
                If you need accurate transparency — not AI guessing — AlphaRemover is built for you.
              </p>
              <ul className="space-y-4">
                {[
                  "Graphic designers creating transparent image assets",
                  "Game developers requiring pixel-perfect sprites",
                  "VFX artists extracting alpha mattes",
                  "Product photographers working with realistic shadows",
                  "Developers needing deterministic image processing"
                ].map((item, i) => (
                  <li key={i} className="flex items-center gap-3 text-obsidian/80 font-medium">
                    <span className="w-6 h-6 rounded-full bg-violet/10 flex items-center justify-center text-violet">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="md:w-1/2 grid grid-cols-2 gap-4">
              <div className="aspect-square bg-white rounded-2xl shadow-sm border border-obsidian/5 p-6 flex flex-col justify-center items-center text-center">
                <div className="w-12 h-12 bg-violet/10 rounded-xl mb-4 text-violet flex items-center justify-center">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /><path d="M2 2l7.586 7.586" /><circle cx="11" cy="11" r="2" /></svg>
                </div>
                <span className="font-bold text-obsidian">Designers</span>
              </div>
              <div className="aspect-square bg-white rounded-2xl shadow-sm border border-obsidian/5 p-6 flex flex-col justify-center items-center text-center translate-y-8">
                <div className="w-12 h-12 bg-violet/10 rounded-xl mb-4 text-violet flex items-center justify-center">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>
                </div>
                <span className="font-bold text-obsidian">Developers</span>
              </div>
              <div className="aspect-square bg-white rounded-2xl shadow-sm border border-obsidian/5 p-6 flex flex-col justify-center items-center text-center">
                <div className="w-12 h-12 bg-violet/10 rounded-xl mb-4 text-violet flex items-center justify-center">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></svg>
                </div>
                <span className="font-bold text-obsidian">Photographers</span>
              </div>
              <div className="aspect-square bg-white rounded-2xl shadow-sm border border-obsidian/5 p-6 flex flex-col justify-center items-center text-center translate-y-8">
                <div className="w-12 h-12 bg-violet/10 rounded-xl mb-4 text-violet flex items-center justify-center">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
                </div>
                <span className="font-bold text-obsidian">Artists</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-20 px-6">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-3xl font-bold text-center text-obsidian mb-12 tracking-tight">Frequently Asked Questions</h2>
          <div className="space-y-6">
            {[
              { q: "Is AlphaRemover free?", a: "Yes. The core version runs entirely in your browser and is free to use." },
              { q: "Does AlphaRemover upload my images to the cloud?", a: "No. All image processing happens locally using the Canvas API. Your images are never transmitted to a server." },
              { q: "Is my data safe?", a: "Yes. Since processing happens inside your browser, your images never leave your device." },
              { q: "Does it use AI?", a: "No. AlphaRemover uses mathematical compositing equations — not machine learning or object detection." },
              { q: "Is this better than AI background removers?", a: "For semi-transparent objects (glass, shadows, smoke, fluids), yes. AI tools often struggle to determine what is foreground vs background. AlphaRemover calculates the exact transparency value per pixel." },
              { q: "Can it handle complex edges like hair or smoke?", a: "Yes — as long as you provide white and black versions, AlphaRemover reconstructs true semi-transparency with pixel-level precision." }
            ].map((item, i) => (
              <div key={i} className="bg-white rounded-xl border border-obsidian/5 p-6 hover:shadow-md transition-all">
                <h3 className="font-bold text-obsidian text-lg mb-2">{item.q}</h3>
                <p className="text-obsidian/60 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section id="extract" className="py-20 px-6">
        <div className="max-w-5xl mx-auto">

          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold text-obsidian mb-4">Upload Your Images</h2>
            <p className="text-obsidian/50">Drop or select the same image rendered on white and black backgrounds.</p>

            {/* Batch Mode Selector */}
            <div className="mt-6 flex justify-center gap-3 flex-wrap">
              {(Object.keys(BATCH_CONFIGS) as BatchMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => {
                    setBatchMode(mode);
                    reset();
                  }}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${batchMode === mode
                    ? "bg-violet text-white shadow-lg shadow-violet/20"
                    : "bg-white text-obsidian/60 hover:bg-obsidian/5 border border-obsidian/10"
                    }`}
                >
                  {BATCH_CONFIGS[mode].label}
                </button>
              ))}
            </div>

            {/* Auto Scale Down Toggle */}
            <div className="mt-5 flex justify-center">
              <button
                onClick={() => setAutoScaleDown(!autoScaleDown)}
                className={`inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all border ${autoScaleDown
                  ? "bg-green-50 text-green-700 border-green-200 shadow-sm shadow-green-100"
                  : "bg-obsidian/5 text-obsidian/50 border-obsidian/10 hover:bg-obsidian/10"
                  }`}
              >
                <span
                  className={`rounded-full relative transition-colors duration-200 flex-shrink-0 ${autoScaleDown ? "bg-green-500" : "bg-obsidian/20"
                    }`}
                  style={{ width: 36, height: 20 }}
                >
                  <span
                    className="absolute rounded-full bg-white shadow-sm transition-transform duration-200"
                    style={{
                      width: 16,
                      height: 16,
                      top: 2,
                      left: autoScaleDown ? 18 : 2,
                    }}
                  />
                </span>
                Auto Scale Down
                <span className="text-xs font-normal opacity-70">
                  (Multi-step Lanczos)
                </span>
              </button>
            </div>

            <p className="text-obsidian/40 text-xs mt-3">
              Max {config.maxDimension}px per side &bull; Max {formatBytes(config.maxFileSize)} per file
              {isBatchMode && ` \u2022 ${config.pairs} pairs`}
              {autoScaleDown && " \u2022 Oversized images auto-scaled"}
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-8 mb-12">
            {/* White BG Upload */}
            <div
              className={`relative rounded-2xl border transition-all duration-200 overflow-hidden ${dragOverWhite
                ? "border-violet bg-violet/5 shadow-lg shadow-violet/10"
                : whiteImages.length > 0
                  ? "border-obsidian/10 bg-white shadow-sm"
                  : "border-obsidian/10 bg-white hover:border-obsidian/20 hover:shadow-md"
                }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverWhite(true);
              }}
              onDragLeave={() => setDragOverWhite(false)}
              onDrop={(e) => handleDrop(e, isBatchMode ? setWhiteImages : ((img: ImageData) => setWhiteImages([img])), setDragOverWhite, isBatchMode)}
            >
              {whiteImages.length > 0 ? (
                <div className="relative w-full h-full p-4 flex flex-col min-h-[260px]">
                  <div className="flex items-center justify-between mb-2 z-10">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-obsidian/70 bg-white/80 px-2.5 py-1 rounded-lg backdrop-blur-sm shadow-sm border border-obsidian/5">
                      <span className="w-3 h-3 rounded-full border-2 border-obsidian/30 bg-white" />
                      White BG {isBatchMode && `(${whiteImages.length})`}
                    </span>
                    <button
                      onClick={() => { setWhiteImages([]); setProcessingState("idle"); setResultUrl(null); }}
                      className="p-1.5 rounded-lg bg-white/80 hover:bg-red-50 text-obsidian/40 hover:text-red-500 transition-colors shadow-sm border border-obsidian/5"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                  </div>
                  <img
                    src={whiteImages[0].url}
                    alt="White background"
                    className="absolute inset-0 w-full h-full object-contain p-8"
                  />
                  <div className="absolute bottom-4 left-4 z-10 text-xs font-mono text-obsidian/40 bg-white/80 px-2 py-1 rounded backdrop-blur-sm border border-obsidian/5">
                    {whiteImages[0].width} × {whiteImages[0].height}
                  </div>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center py-12 px-6 cursor-pointer group h-full">
                  <div className="w-14 h-14 rounded-2xl bg-obsidian/5 group-hover:bg-violet/10 flex items-center justify-center mb-5 transition-colors border border-transparent group-hover:border-violet/20">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-obsidian/30 group-hover:text-violet" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </svg>
                  </div>
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-violet/5 mb-3 group-hover:bg-violet/10 transition-colors">
                    <span className="w-3 h-3 rounded-full border border-obsidian/20 bg-white flex-shrink-0" />
                    <span className="font-bold text-obsidian text-sm group-hover:text-violet transition-colors">White Background</span>
                  </div>
                  <span className="text-sm text-obsidian/40 mt-1">Drop image{isBatchMode ? 's' : ''} or click to browse</span>
                  <span className="inline-flex mt-4 px-3 py-1 rounded-lg bg-obsidian/5 text-xs font-medium text-obsidian/40">PNG, JPG, WebP</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple={isBatchMode}
                    className="hidden"
                    onChange={(e) => handleFileSelect(e, isBatchMode ? setWhiteImages : ((img: ImageData) => setWhiteImages([img])), isBatchMode)}
                  />
                </label>
              )}
            </div>

            {/* Black BG Upload */}
            <div
              className={`relative rounded-2xl border transition-all duration-200 overflow-hidden ${dragOverBlack
                ? "border-violet bg-obsidian shadow-lg shadow-violet/10"
                : blackImages.length > 0
                  ? "border-obsidian/10 bg-obsidian shadow-sm"
                  : "border-obsidian/10 bg-obsidian hover:border-obsidian/30 hover:shadow-md"
                }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverBlack(true);
              }}
              onDragLeave={() => setDragOverBlack(false)}
              onDrop={(e) => handleDrop(e, isBatchMode ? setBlackImages : ((img: ImageData) => setBlackImages([img])), setDragOverBlack, isBatchMode)}
            >
              {blackImages.length > 0 ? (
                <div className="relative w-full h-full p-4 flex flex-col min-h-[260px]">
                  <div className="flex items-center justify-between mb-2 z-10">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-obsidian/80 bg-white/95 px-2.5 py-1 rounded-lg backdrop-blur-sm shadow-sm">
                      <span className="w-3 h-3 rounded-full bg-obsidian" />
                      Black BG {isBatchMode && `(${blackImages.length})`}
                    </span>
                    <button
                      onClick={() => { setBlackImages([]); setProcessingState("idle"); setResultUrl(null); }}
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white/60 hover:text-red-300 transition-colors backdrop-blur-sm border border-white/10"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                  </div>
                  <img
                    src={blackImages[0].url}
                    alt="Black background"
                    className="absolute inset-0 w-full h-full object-contain p-8"
                  />
                  <div className="absolute bottom-4 left-4 z-10 text-xs font-mono text-white/60 bg-white/10 px-2 py-1 rounded backdrop-blur-sm border border-white/10">
                    {blackImages[0].width} × {blackImages[0].height}
                  </div>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center py-12 px-6 cursor-pointer group h-full">
                  <div className="w-14 h-14 rounded-2xl bg-white/5 group-hover:bg-violet/20 flex items-center justify-center mb-5 transition-colors border border-white/5 group-hover:border-violet/30">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-white/30 group-hover:text-violet-300" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <polyline points="21 15 16 10 5 21" />
                    </svg>
                  </div>
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 mb-3 group-hover:bg-violet/20 transition-colors border border-white/5">
                    <span className="w-3 h-3 rounded-full bg-white border border-white/20 flex-shrink-0 shadow-sm" />
                    <span className="font-bold text-white text-sm group-hover:text-violet-300 transition-colors">Black Background</span>
                  </div>
                  <span className="text-sm text-white/40 mt-1">Drop image{isBatchMode ? 's' : ''} or click to browse</span>
                  <span className="inline-flex mt-4 px-3 py-1 rounded-lg bg-white/10 text-xs font-medium text-white/40 border border-white/5">PNG, JPG, WebP</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple={isBatchMode}
                    className="hidden"
                    onChange={(e) => handleFileSelect(e, isBatchMode ? setBlackImages : ((img: ImageData) => setBlackImages([img])), isBatchMode)}
                  />
                </label>
              )}
            </div>
          </div>

          {/* Action Area */}
          <div className="flex justify-center mb-12 min-h-[60px]">
            {processingState === "processing" ? (
              <div className="flex flex-col items-center gap-3 animate-fade-in">
                <div className="flex items-center gap-3 text-violet font-medium">
                  <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
                    <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                  {isBatchMode ? `Processing Pair ${currentPairIndex} of ${whiteImages.length}...` : "Processing Pixels..."}
                </div>
                <div className="w-48 h-1.5 bg-obsidian/5 rounded-full overflow-hidden">
                  <div className="h-full bg-violet transition-all duration-300" style={{ width: `${progress}%` }} />
                </div>
              </div>
            ) : processingState === "error" ? (
              <div className="flex flex-col items-center gap-3 animate-fade-in">
                <div className="inline-flex items-center gap-2 text-red-600 bg-red-50 px-4 py-3 rounded-xl text-sm font-medium border border-red-100">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                  {errorMsg}
                </div>
                <button onClick={reset} className="text-sm text-obsidian/50 hover:text-obsidian underline">Reset</button>
              </div>
            ) : bothReady && processingState !== "done" ? (
              <button
                onClick={extractMatte}
                className="animate-fade-in inline-flex items-center gap-3 px-10 py-4 bg-violet hover:bg-violet-hover text-white rounded-xl font-bold text-lg transition-all duration-200 shadow-xl shadow-violet/20 hover:shadow-2xl hover:shadow-violet/30 hover:-translate-y-0.5"
              >
                Run Extraction
              </button>
            ) : null}
          </div>

          {/* Result Section */}
          {processingState === "done" && (isBatchMode ? batchResults.length > 0 : resultUrl) && (
            <div ref={resultSectionRef} className="animate-fade-in-up">
              <div className="bg-white rounded-3xl border border-obsidian/5 overflow-hidden shadow-2xl shadow-obsidian/10">
                {/* Header */}
                <div className="px-8 py-6 border-b border-obsidian/5 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div>
                    <h3 className="font-bold text-obsidian text-xl flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-green-500" />
                      Extraction Complete
                    </h3>
                    <p className="text-obsidian/50 text-sm mt-1">
                      {isBatchMode
                        ? `${batchResults.length} images processed`
                        : `${resultDimensions.w}×${resultDimensions.h} \u2022 ${fileSize}`
                      }
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={reset} className="px-4 py-2.5 text-sm font-semibold text-obsidian/60 hover:text-obsidian bg-obsidian/5 hover:bg-obsidian/10 rounded-xl transition-colors">
                      Start Over
                    </button>
                    <div className="flex rounded-xl shadow-lg shadow-violet/20 overflow-hidden">
                      <div className="relative bg-violet hover:bg-violet-hover transition-colors border-r border-white/20">
                        <select
                          value={downloadFormat}
                          onChange={(e) => setDownloadFormat(e.target.value as any)}
                          className="appearance-none bg-transparent text-white text-sm font-bold pl-3 pr-8 py-2.5 outline-none cursor-pointer hover:bg-white/10 transition-colors"
                        >
                          <option value="png" className="text-obsidian">PNG</option>
                          <option value="webp" className="text-obsidian">WebP (Lossless)</option>
                          <option value="webp-lossy" className="text-obsidian">WebP (Lossy)</option>
                        </select>
                        <svg className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-white/80" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      </div>
                      <button
                        onClick={isBatchMode ? downloadBatchResults : downloadResult}
                        className="px-4 py-2.5 text-sm font-bold text-white bg-violet hover:bg-violet-hover transition-colors flex items-center gap-2"
                      >
                        Download
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Preview Toolbar */}
                <div className="px-8 py-3 border-b border-obsidian/5 bg-cloud/30 flex items-center gap-3 overflow-x-auto">
                  <span className="text-xs font-bold uppercase tracking-wider text-obsidian/40 mr-1">Background:</span>
                  {(
                    [
                      { key: "checker", label: "Checkerboard" },
                      { key: "white", label: "White" },
                      { key: "black", label: "Black" },
                      { key: "color", label: "Color" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      onClick={() => setPreviewBg(opt.key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${previewBg === opt.key
                        ? "bg-violet text-white shadow-md shadow-violet/20"
                        : "bg-white text-obsidian/60 hover:bg-white hover:text-obsidian border border-obsidian/5"
                        }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  {previewBg === "color" && (
                    <input
                      type="color"
                      value={customColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      className="w-8 h-8 rounded-lg border-2 border-white shadow-sm cursor-pointer ml-1"
                    />
                  )}
                </div>

                {/* Main Preview */}
                <div
                  className={`relative p-10 flex items-center justify-center min-h-[400px] transition-colors duration-300 ${previewBg === "checker" ? "checkerboard" : ""
                    }`}
                  style={{
                    backgroundColor:
                      previewBg === "white"
                        ? "#ffffff"
                        : previewBg === "black"
                          ? "#111111"
                          : previewBg === "color"
                            ? customColor
                            : undefined,
                  }}
                >
                  {isBatchMode ? (
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 w-full">
                      {batchResults.map((result, idx) => (
                        <div key={idx} className="relative group">
                          <img
                            src={result.url}
                            alt={`Result ${idx + 1}`}
                            className="w-full h-40 object-contain rounded-lg border border-obsidian/10"
                            style={{ filter: "drop-shadow(0 4px 12px rgba(0,0,0,0.1))" }}
                          />
                          <p className="text-xs text-obsidian/40 text-center mt-2">{result.name}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <img
                      src={resultUrl!}
                      alt="Extracted result"
                      className="max-w-full max-h-[600px] object-contain transition-all duration-300"
                      style={{ filter: "drop-shadow(0 10px 40px rgba(0,0,0,0.15))" }}
                    />
                  )}
                </div>

                {/* Comparison Feature - Single Mode Only */}
                {!isBatchMode && whiteImages.length > 0 && blackImages.length > 0 && resultUrl && (
                  <div className="px-10 py-8 border-t border-obsidian/5 bg-cloud/20">
                    <p className="text-xs font-bold uppercase tracking-wider text-obsidian/40 mb-4">Comparison</p>
                    <div className="grid md:grid-cols-3 gap-6">
                      {/* White Input */}
                      <div className="bg-white rounded-xl p-4 border border-obsidian/5 shadow-sm hover:shadow-md transition-all">
                        <div className="rounded-lg overflow-hidden h-32 flex items-center justify-center mb-3 border border-obsidian/5 bg-white">
                          <img src={whiteImages[0].url} alt="White Input" className="max-w-full max-h-full object-contain" />
                        </div>
                        <p className="text-center text-xs font-bold text-obsidian/60">White Input</p>
                      </div>

                      {/* Black Input */}
                      <div className="bg-white rounded-xl p-4 border border-obsidian/5 shadow-sm hover:shadow-md transition-all">
                        <div className="rounded-lg overflow-hidden h-32 flex items-center justify-center mb-3 border border-obsidian/5 bg-obsidian">
                          <img src={blackImages[0].url} alt="Black Input" className="max-w-full max-h-full object-contain" />
                        </div>
                        <p className="text-center text-xs font-bold text-obsidian/60">Black Input</p>
                      </div>

                      {/* Extracted */}
                      <div className="bg-white rounded-xl p-4 border border-obsidian/5 shadow-sm hover:shadow-md transition-all">
                        <div className="checkerboard rounded-lg overflow-hidden h-32 flex items-center justify-center mb-3 border border-obsidian/5">
                          <img src={resultUrl} alt="Extracted" className="max-w-full max-h-full object-contain" />
                        </div>
                        <p className="text-center text-xs font-bold text-obsidian/60">Extracted</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      </main>
      {/* Premium Footer Brand */}
      <footer className="w-full bg-obsidian py-24 relative overflow-hidden mt-12">
        <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-white/10 to-transparent"></div>
        <div className="max-w-4xl mx-auto flex flex-col items-center justify-center relative z-10">
          <div className="relative group cursor-default">
            <div className="absolute -inset-16 bg-white/5 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-700"></div>
            <img
              src="/extracted-alpha-logo-opt.webp"
              alt="AlphaRemover — Professional transparency reconstruction tool"
              className="w-48 h-48 sm:w-64 sm:h-64 object-contain brightness-0 invert drop-shadow-[0_0_25px_rgba(255,255,255,0.1)] mb-6 relative z-10 transition-transform duration-500 hover:scale-105"
              loading="lazy"
              width="256"
              height="256"
            />
          </div>
          <p className="text-xl font-bold text-white tracking-widest uppercase opacity-80 mb-8 font-sans">
            AlphaRemover
          </p>
          <p className="text-white/40 text-sm max-w-lg text-center leading-relaxed mb-8 px-6">
            Professional-grade transparency reconstruction. 100% client-side, secure, and deterministic.
          </p>
          <p className="text-white/20 text-xs font-mono">
            &copy; {new Date().getFullYear()} AlphaRemover
          </p>
        </div>
      </footer>
    </div>
  );
}
