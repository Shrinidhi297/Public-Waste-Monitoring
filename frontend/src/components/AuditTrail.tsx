import { AuditEntry } from '../lib/api';
import { ShieldCheck, UserCheck, Truck, AlertTriangle } from 'lucide-react';

interface AuditTrailProps {
  entries: AuditEntry[];
}

export function AuditTrail({ entries }: AuditTrailProps) {
  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'admin':
      case 'supervisor':
        return <ShieldCheck className="w-3.5 h-3.5 text-accent" />;
      case 'driver':
        return <Truck className="w-3.5 h-3.5 text-state-assigned" />;
      default:
        return <UserCheck className="w-3.5 h-3.5 text-muted" />;
    }
  };

  if (!entries || entries.length === 0) {
    return <p className="text-xs text-muted">No audit trail entries recorded yet.</p>;
  }

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-semibold text-muted">
        Chain of custody audit trail
      </h4>
      <ol className="relative border-l border-line space-y-3.5 ml-2">
        {entries.map((entry) => (
          <li key={entry.id} className="ml-4">
            <span className="absolute -left-2 flex items-center justify-center w-4 h-4 rounded-full bg-bg border border-line">
              {getRoleIcon(entry.actor_role)}
            </span>
            <div className="flex flex-col">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  {entry.action}
                </span>
                <time className="text-[10px] text-muted font-mono">
                  {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </time>
              </div>
              <span className="text-xs text-muted">
                {entry.actor_name} ({entry.actor_role})
              </span>
              {entry.notes && (
                <p className="mt-1 text-xs text-ink/80 bg-glass p-2 rounded-lg border border-line">
                  {entry.notes}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
