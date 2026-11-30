import { NOT_SCORED_LABEL, type ScoreBreakdownView } from '@whitebank-lending-mvp/core/api';
import { cn } from '../lib/cn';

export interface ScoreBreakdownProps {
  /** Null when the decision was not scored. */
  readonly breakdown: ScoreBreakdownView | null;
  readonly className?: string;
}

function signed(points: number): string {
  return points > 0 ? `+${points}` : String(points);
}

/** A gain reads green and a loss red; the sign carries the meaning, the colour only helps. */
function pointsTone(points: number): string {
  if (points > 0) return 'text-success-soft-foreground';
  return points < 0 ? 'text-destructive-soft-foreground' : '';
}

/** Points for each scorecard characteristic and the total. */
export function ScoreBreakdown({ breakdown, className }: ScoreBreakdownProps) {
  if (breakdown === null) {
    return <p className={cn('text-sm text-muted-foreground', className)}>{NOT_SCORED_LABEL}</p>;
  }
  return (
    <table className={cn('w-full table-fixed border-collapse text-sm', className)}>
      <caption className="sr-only">Score breakdown</caption>
      <thead>
        <tr className="border-b border-border text-left text-[12.5px] font-bold text-muted-foreground">
          <th scope="col" className="py-2 pr-2 font-medium">
            Characteristic
          </th>
          <th scope="col" className="w-20 py-2 text-right font-medium">
            Points
          </th>
        </tr>
      </thead>
      <tbody>
        {breakdown.lines.map((line) => (
          <tr key={line.key} className="border-b border-border last:border-b-0">
            <td className="break-words py-2 pr-2">
              <span className="text-[14.5px] font-bold">{line.label}</span>
              {line.detail ? <span className="block text-[13px] text-muted-foreground">{line.detail}</span> : null}
            </td>
            <td className={cn('py-2 text-right text-[15px] font-bold tabular-nums', pointsTone(line.points))}>{signed(line.points)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="bg-muted text-[15px]">
          <th scope="row" className="rounded-l-lg py-3 pl-3.5 pr-2 text-left font-extrabold">
            Total score
          </th>
          <td className="rounded-r-lg py-3 pr-3.5 text-right font-extrabold tabular-nums">{breakdown.total}</td>
        </tr>
      </tfoot>
    </table>
  );
}
