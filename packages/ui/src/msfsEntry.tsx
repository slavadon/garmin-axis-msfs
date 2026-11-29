import { render } from 'preact';
import type { DisplayId } from '@axis/protocol';
import { AxisDisplay } from './AxisDisplay.js';

export interface MountAxisPanelOptions {
  container: HTMLElement;
  displayId: DisplayId;
  wsUrl?: string;
  showVirtualBezel?: boolean;
}

/**
 * Mounts Garmin AXIS into an MSFS Coherent GT In-Game Panel container.
 * Returns an unmount callback that strictly disposes the singleton WebSocket.
 */
export function mountAxisPanel(opts: MountAxisPanelOptions): () => void {
  const wsUrl = opts.wsUrl ?? 'ws://127.0.0.1:18116/ws';
  render(
    <AxisDisplay
      displayId={opts.displayId}
      wsUrl={wsUrl}
      clientKind="msfs_panel"
      showVirtualBezel={opts.showVirtualBezel ?? true}
    />,
    opts.container
  );

  return () => {
    render(null, opts.container);
  };
}
