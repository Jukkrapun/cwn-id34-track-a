import { telemetry } from "../../lib/queries";
import Refresh from "./refresh";

export default async function Telemetry() {
  const { pending, upstreams } = await telemetry();
  return <main className="wide">
    <Refresh />
    <h1>สถานะระบบ</h1>
    <p>จำนวนภาพปกติที่ยังประมวลผลไม่เสร็จ <strong data-testid="telemetry-pending">{pending}</strong> ภาพ</p>
    <div className="scroll">
      <table>
        <thead><tr><th>ปลายทาง</th><th>สถานะ</th><th>คำขอสำเร็จ</th></tr></thead>
        <tbody>{upstreams.map(r => <tr key={r.upstream} data-testid="upstream-row"
          data-upstream={r.upstream} data-state={r.state} data-count={r.count}>
          <td>{r.upstream}</td><td>{r.state}</td><td>{r.count}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </main>;
}
