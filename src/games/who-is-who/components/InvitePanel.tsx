import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../platform/components/Button';
import ui from '../../../platform/components/ui.module.css';
import { buildInvitationUrl } from '../../../platform/invitations/invitation-url';
import { renderQrSvg } from '../../../platform/invitations/qr-code';
import styles from '../styles/game.module.css';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers or contexts without the async Clipboard API.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

export function InvitePanel({ roomCode }: { roomCode: string }) {
  const { t } = useTranslation();
  const url = buildInvitationUrl(roomCode, window.location.href);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    void renderQrSvg(url).then((svg) => {
      if (live) setQr(svg);
    });
    return () => {
      live = false;
    };
  }, [url]);

  const canShare = typeof navigator.share === 'function';

  return (
    <section className={`${ui.card} ${styles.stack}`} aria-labelledby="invite-title">
      <h2 id="invite-title">{t('lobby.invite')}</h2>
      <p className={styles.muted}>{t('lobby.scan')}</p>
      <div
        className={styles.qr}
        role="img"
        aria-label={t('lobby.qrAlt')}
        dangerouslySetInnerHTML={{ __html: qr }}
      />
      <div className={styles.center}>
        <p className={ui.hint}>{t('lobby.roomCode')}</p>
        <p className={styles.roomCode} data-testid="room-code">
          {roomCode}
        </p>
      </div>
      <div className={styles.row}>
        <Button
          onClick={async () => {
            if (await copyText(url)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }
          }}
        >
          <span aria-live="polite">{copied ? t('lobby.copied') : t('lobby.copyLink')}</span>
        </Button>
        {canShare && (
          <Button
            onClick={() => {
              void navigator.share({ title: t('app.title'), text: t('lobby.shareText'), url }).catch(() => {});
            }}
          >
            {t('lobby.share')}
          </Button>
        )}
      </div>
      <input className="visually-hidden" readOnly value={url} data-testid="invite-url" tabIndex={-1} aria-hidden="true" />
    </section>
  );
}
