export interface PreparedKycImage {
  dataUrl: string;
  mimeType: 'image/jpeg';
  sizeBytes: number;
  fileName: string;
}

const MAX_DATA_URL_LENGTH = 210_000;
const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024;

function encodeCanvasWithinLimit(
  source: HTMLImageElement | HTMLCanvasElement,
  sourceWidth: number,
  sourceHeight: number,
  fileName: string,
): PreparedKycImage {
  const dimensionSteps = [1080, 860, 680];
  const qualitySteps = [0.82, 0.72, 0.6, 0.48];

  for (const maxDim of dimensionSteps) {
    const scale = Math.min(1, maxDim / Math.max(sourceWidth, sourceHeight));
    const targetW = Math.max(1, Math.round(sourceWidth * scale));
    const targetH = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Impossible de préparer le canevas de traitement d’image.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);

    for (const quality of qualitySteps) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
        return {
          dataUrl,
          mimeType: 'image/jpeg',
          sizeBytes: dataUrl.length,
          fileName: fileName.slice(0, 120) || 'kyc-photo.jpg',
        };
      }
    }
  }

  throw new Error('Image trop volumineuse après compression. Veuillez choisir une photo plus nette ou plus légère.');
}

export async function prepareKycImageFile(file: File): Promise<PreparedKycImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner un fichier image valide (JPG, PNG ou WebP).');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Le fichier dépasse la taille maximale autorisée de 15 Mo.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Impossible de lire ce fichier image.'));
      el.src = objectUrl;
    });

    return encodeCanvasWithinLimit(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      file.name,
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function prepareKycCanvasSnapshot(
  video: HTMLVideoElement,
  fileName: string,
): PreparedKycImage {
  const width = video.videoWidth || 720;
  const height = video.videoHeight || 540;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossible de capturer l’image depuis la caméra.');
  }
  ctx.drawImage(video, 0, 0, width, height);
  return encodeCanvasWithinLimit(canvas, width, height, fileName);
}
