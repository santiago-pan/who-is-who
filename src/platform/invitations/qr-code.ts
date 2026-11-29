import QRCode from 'qrcode';

/** Renders a QR code locally (no external service) as an SVG string. */
export function renderQrSvg(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    color: { dark: '#2b2540', light: '#ffffff' },
  });
}
