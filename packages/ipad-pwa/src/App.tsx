import { useEffect, useMemo, useState } from 'preact/hooks';
import type { DisplayId } from '@axis/protocol';
import { AxisDisplay, type ConnectionStatus } from '@axis/ui';

function getInitialDisplayId(): DisplayId {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('display');
  if (q === 'GDU2') return 'GDU2';
  const stored = window.localStorage.getItem('axis.displayId');
  return stored === 'GDU2' ? 'GDU2' : 'GDU1';
}

function getDefaultWsUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('ws');
  if (q) return q;
  const stored = window.localStorage.getItem('axis.wsUrl');
  if (stored) return stored;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function App() {
  const [displayId, setDisplayId] = useState<DisplayId>(() => getInitialDisplayId());
  const [wsUrl, setWsUrl] = useState<string>(() => getDefaultWsUrl());
  const [wsDraft, setWsDraft] = useState<string>(() => getDefaultWsUrl());
  const [showBezel, setShowBezel] = useState<boolean>(true);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [stats, setStats] = useState<{ fps: number; latencyMs: number | null; status: ConnectionStatus }>({
    fps: 0,
    latencyMs: null,
    status: 'connecting',
  });

  // Request Screen Wake Lock so iPad doesn't sleep mid-flight
  useEffect(() => {
    let sentinel: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };

    const acquire = async () => {
      try {
        if (nav.wakeLock) {
          sentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore if unsupported or battery-saver blocks wake lock
      }
    };

    void acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel) {
        void sentinel.release();
      }
    };
  }, []);

  const isIpad = useMemo(() => /iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document, []);

  const updateDisplayId = (next: DisplayId) => {
    setDisplayId(next);
    window.localStorage.setItem('axis.displayId', next);
  };

  const applyWsUrl = () => {
    const trimmed = wsDraft.trim();
    if (!trimmed) return;
    setWsUrl(trimmed);
    window.localStorage.setItem('axis.wsUrl', trimmed);
    setDrawerOpen(false);
  };

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <AxisDisplay
        displayId={displayId}
        wsUrl={wsUrl}
        clientKind={isIpad ? 'ipad_pwa' : 'desktop_browser'}
        showVirtualBezel={showBezel}
        onStats={setStats}
      />

      {/* Unobtrusive Setup Trigger (centered on the bezel left of USB-C so it never overlaps MFW dock) */}
      <button
        type="button"
        onClick={() => setDrawerOpen((v) => !v)}
        style={{
          position: 'fixed',
          left: '50%',
          transform: 'translateX(-50%)',
          bottom: showBezel ? '4px' : '8px',
          zIndex: 40,
          background: 'rgba(10, 10, 10, 0.72)',
          color: '#7c8490',
          border: '1px solid #2b2b2b',
          borderRadius: '999px',
          padding: '2px 8px',
          fontSize: '9.5px',
          fontFamily: 'Roboto, Segoe UI, sans-serif',
          cursor: 'pointer',
        }}
        title="Display & Bridge Setup"
      >
        {displayId} · {stats.fps}FPS
      </button>

      {drawerOpen && (
        <div
          style={{
            position: 'fixed',
            right: '12px',
            bottom: showBezel ? '98px' : '44px',
            width: '320px',
            background: '#0c121b',
            border: '1px solid #00d4ff',
            borderRadius: '8px',
            padding: '12px',
            zIndex: 50,
            color: '#f1f6fc',
            fontFamily: 'Segoe UI, sans-serif',
            boxShadow: '0 12px 32px rgba(0,0,0,0.65)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px',
              fontSize: '12px',
              fontWeight: 700,
              color: '#00d4ff',
            }}
          >
            <span>DISPLAY &amp; CONNECTION SETUP</span>
            <button type="button" class="axis-btn" onClick={() => setDrawerOpen(false)}>
              ✕
            </button>
          </div>

          <div style={{ marginBottom: '10px' }}>
            <div style={{ fontSize: '11px', color: '#8fa3bc', marginBottom: '4px' }}>Display Unit</div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                class="axis-btn"
                style={{ flex: 1, borderColor: displayId === 'GDU1' ? '#00d4ff' : undefined }}
                onClick={() => updateDisplayId('GDU1')}
              >
                GDU1 (PFD / Split)
              </button>
              <button
                type="button"
                class="axis-btn"
                style={{ flex: 1, borderColor: displayId === 'GDU2' ? '#00d4ff' : undefined }}
                onClick={() => updateDisplayId('GDU2')}
              >
                GDU2 (MFD)
              </button>
            </div>
          </div>

          <div style={{ marginBottom: '10px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
              <input
                type="checkbox"
                checked={showBezel}
                onChange={(e) => setShowBezel((e.target as HTMLInputElement).checked)}
              />
              Show Virtual Bezel &amp; Dual Concentric Knobs
            </label>
          </div>

          <div style={{ marginBottom: '8px' }}>
            <div style={{ fontSize: '11px', color: '#8fa3bc', marginBottom: '4px' }}>Bridge WebSocket URL</div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                value={wsDraft}
                onInput={(e) => setWsDraft((e.target as HTMLInputElement).value)}
                style={{
                  flex: 1,
                  background: '#05080d',
                  color: '#f1f6fc',
                  border: '1px solid #2b3d54',
                  borderRadius: '4px',
                  padding: '4px 6px',
                  fontSize: '11px',
                  fontFamily: 'Consolas, monospace',
                }}
              />
              <button type="button" class="axis-btn" onClick={applyWsUrl}>
                Connect
              </button>
            </div>
          </div>

          <div style={{ fontSize: '10px', color: '#8fa3bc', fontFamily: 'Consolas, monospace' }}>
            Status: {stats.status} · RTT: {stats.latencyMs ?? '--'} ms
          </div>
        </div>
      )}
    </div>
  );
}
