import { isRecord } from '../shared/telemetry.js';
import type { CpfRequest, CpfResult } from '../shared/cpf.js';
import type { PathFollowingBuffer } from './pathFollowingBuffer.js';
import type { RosServiceArgs, RosDoubleParameter } from '../shared/rosParameters.js';
type Connection = { hasVehicle: (id: string) => boolean; callService: (name: string, type: string, args: RosServiceArgs) => Promise<unknown> };
export function createCpfCoordinator(getConnection: () => Connection, pf: PathFollowingBuffer) {
  let busy = false;
  return async (request: CpfRequest): Promise<CpfResult[]> => {
    if (busy) throw new Error('A fleet operation is already in progress.');
    const connection = getConnection();
    if (request.generation !== pf.generationId) throw new Error('ROS source changed. Refresh fleet status before sending.');
    if (request.members.some(m => !connection.hasVehicle(m.vehicleId))) throw new Error('One or more selected vehicles are unavailable.');
    busy = true;
    const results: CpfResult[] = request.members.map(m => ({ vehicleId: m.vehicleId, success: true, message: '' }));
    const call = async (id: string, suffix: string, type = 'std_srvs/srv/Trigger', args: Parameters<Connection['callService']>[2] = {}) => {
      if (getConnection() !== connection) throw new Error('ROS source changed; operation stopped.');
      const response = await connection.callService(`/${id}/${suffix}`, type, args);
      if (!isRecord(response) || typeof response.success !== 'boolean') throw new Error('Invalid acknowledgement; command may have executed. No automatic retry.');
      if (!response.success) throw new Error(typeof response.message === 'string' ? response.message : `${suffix} rejected.`);
    };
    const phases = request.action === 'start-mission' ? ['start-pf', 'start-cpf'] : request.action === 'stop-mission' ? ['stop-cpf', 'stop-pf'] : [request.action];
    try {
      for (const phase of phases) {
        await Promise.all(request.members.map(async (member, index) => {
          const { vehicleId: id } = member;
          try {
            if (phase === 'upload') {
              const state = pf.snapshot(id, { metadataOnly: true });
              if (state.missionStatus !== 0 && state.missionStatus !== 4) throw new Error('Confirm Idle (0) or Waypoint (4) before replacing the path.');
              await call(id, 'ResetPath', 'farol2_planning/srv/ResetPath', { reset_path: true });
              for (const s of member.sections) {
                // Polar stores absolute UTM easting/northing; Farol expects north/east.
                const start = [s.start[1], s.start[0]], end = [s.end[1], s.end[0]];
                if (s.kind === 'line') await call(id, 'SpawnLinePath', 'farol2_planning/srv/SpawnLine', { start_point: [...start, 0], end_point: [...end, 0], ref_point: [0, 0, 0] });
                else await call(id, 'SpawnArc2DPath', 'farol2_planning/srv/SpawnArc2D', { start_point: start, end_point: end, center_point: [s.center![1], s.center![0]], direction: s.direction!, z: 0 });
                await call(id, 'SetConstVdVehicle', 'farol2_planning/srv/SetConstSpeed', { speed: s.speed, default_speed: s.speed });
              }
            } else if (phase === 'gains') {
              if (getConnection() !== connection) throw new Error('ROS source changed; operation stopped.');
              const parameters: RosDoubleParameter[] = Object.entries(request.gains!).map(([key, value]) => ({ name: `gains.event_triggered.${key}`, value: { type: 3, double_value: value } }));
              const response = await connection.callService(`/${id}/cooperative/cpf/set_parameters_atomically`, 'rcl_interfaces/srv/SetParametersAtomically', { parameters });
              if (getConnection() !== connection) throw new Error('ROS source changed before acknowledgement. The update may have executed; no automatic retry.');
              if (!isRecord(response) || !isRecord(response.result) || typeof response.result.successful !== 'boolean') throw new Error('Invalid parameter acknowledgement; update may have executed. No automatic retry.');
              if (!response.result.successful) throw new Error(typeof response.result.reason === 'string' && response.result.reason ? response.result.reason : 'CPF gain update rejected.');
            } else if (phase === 'topology') await call(id, 'cooperative/ChangeTopology', 'farol2_cpf/srv/ChangeTopology', { adjacency_matrix: request.topology! });
            else await call(id, phase === 'start-pf' ? 'path_following/Start' : phase === 'stop-pf' ? 'path_following/Stop' : phase === 'start-cpf' ? 'cooperative/Start' : 'cooperative/Stop');
            results[index].message += `${phase}: acknowledged. `;
          } catch (error) { results[index].success = false; results[index].message += error instanceof Error ? error.message : 'Request failed; outcome uncertain.'; }
        }));
        if (results.some(r => !r.success) && request.action !== 'stop-mission') {
          if (request.action === 'start-mission' && phase === 'start-pf') {
            for (const result of results) if (result.success) { result.success = false; result.message += 'CPF start skipped because another vehicle failed to start PF.'; }
          }
          break;
        }
      }
      return results;
    } finally { busy = false; }
  };
}
