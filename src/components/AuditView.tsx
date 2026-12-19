import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AuditLog } from '../types/hr';
import { formatPktDateTime } from '../lib/pkt';
import { EmptyState, inputCls, PageHeader } from './UI';

export function AuditView({ auditLogs }: { auditLogs: AuditLog[] }) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.entityType.toLowerCase().includes(q),
    );
  }, [auditLogs, search]);

  return (
    <div>
      <PageHeader
        title="Audit Logs"
        subtitle="Immutable record of attendance edits, manual adjustments, payroll approvals, and cash payouts."
      />

      <div className="mb-5 relative max-w-sm">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by action, employee, or actor..."
          className={`${inputCls} pl-9`}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No audit events found"
          description="Every mutation performed by Admin or HR is permanently recorded here."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">Time (PKT)</th>
                  <th className="py-3 px-4 font-medium">Action</th>
                  <th className="py-3 px-4 font-medium">Summary</th>
                  <th className="py-3 px-5 font-medium">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {log.timestamp?.toDate
                        ? formatPktDateTime(log.timestamp.toDate())
                        : 'Just now'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-900">{log.summary}</td>
                    <td className="py-3 px-5 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {log.actorEmail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
