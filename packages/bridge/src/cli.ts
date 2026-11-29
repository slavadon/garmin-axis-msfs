import qrcode from 'qrcode-terminal';
import type { AirframeId, SystemTopology } from '@axis/protocol';
import { AxisBridgeServer, getLanAddresses } from './server.js';

function getArgValue(prefix: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const isMock = process.argv.includes('--mock');
const port = Number(getArgValue('--port=') ?? process.env.AXIS_PORT ?? '18116');
const airframeArg = getArgValue('--airframe=');
const airframeId: AirframeId = airframeArg === 'c182t_g1000' ? 'c182t_g1000' : 'c172_g1000';
const topologyArg = getArgValue('--topology=');
const topology: SystemTopology =
  topologyArg === 'dual_pfd_mfd' ? 'dual_pfd_mfd' : 'single_116nc';

const server = new AxisBridgeServer({
  port,
  mock: isMock,
  airframeId,
  topology,
});

await server.start();

const lanIps = getLanAddresses();
const primaryUrl = lanIps.length > 0 ? `http://${lanIps[0]}:${port}` : `http://127.0.0.1:${port}`;

console.log('');
console.log('==============================================================');
console.log('  Garmin AXIS Companion Bridge (MSFS 2020/2024 + iPad PWA)');
console.log('==============================================================');
console.log(`  Mode      : ${isMock ? 'MOCK SIM (50Hz synthetic flight)' : 'MSFS SimConnect (50Hz live)'}`);
console.log(`  Airframe  : ${airframeId}`);
console.log(`  Topology  : ${topology}`);
console.log(`  Local URL : http://127.0.0.1:${port}`);
for (const ip of lanIps) {
  console.log(`  iPad URL  : http://${ip}:${port}`);
}
console.log(`  WS Hub    : ws://127.0.0.1:${port}/ws`);
console.log('--------------------------------------------------------------');
console.log('  Scan with iPad Camera -> Open in Safari -> Add to Home Screen:');
qrcode.generate(primaryUrl, { small: true });
console.log('==============================================================');
console.log('');

const shutdown = async () => {
  console.log('\n[AXIS Bridge] Shutting down...');
  await server.stop();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
