import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Calendar, Mail, CheckCircle2, ShieldCheck } from 'lucide-react';

interface WorkspacePermissionsModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  hasConsent?: boolean;
  onDisconnect?: () => void;
}

export const WorkspacePermissionsModal: React.FC<WorkspacePermissionsModalProps> = ({
  isOpen,
  onOpenChange,
  hasConsent: _hasConsent,
  onDisconnect: _onDisconnect,
}) => {
  const permissions = [
    {
      title: 'Google Calendar',
      icon: <Calendar className="w-5 h-5 text-amber-400" />,
      description: 'Sync event schedules, create calendar entries, and coordinate event timelines seamlessly.',
      reason: 'Necessary for event coordination and schedule syncing.',
    },
    {
      title: 'Gmail (Drafting)',
      icon: <Mail className="w-5 h-5 text-amber-400" />,
      description: 'The assistant drafts invitations, announcements, and follow-ups directly in your Gmail drafts.',
      reason: 'Prepares ready-to-review emails without sending them automatically.',
    },
    {
      title: 'Google Tasks',
      icon: <CheckCircle2 className="w-5 h-5 text-amber-400" />,
      description: 'Automatically creates task checklists from event agendas and planning milestones.',
      reason: 'Keeps event preparation organized and actionable.',
    },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px] bg-neutral-950 border-neutral-800 text-neutral-100 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-semibold mb-1 text-white">
            <ShieldCheck className="w-6 h-6 text-amber-500" />
            Google Workspace Permissions
          </DialogTitle>
          <DialogDescription className="text-neutral-400 text-xs leading-relaxed">
            EventMocha requests limited permissions to sync event schedules and draft communications. Your credentials are securely managed with industry-standard encryption.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 my-4">
          {permissions.map((perm) => (
            <div key={perm.title} className="flex gap-3.5 p-3 rounded-xl bg-neutral-900/60 border border-neutral-800/60">
              <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-neutral-800/80 flex items-center justify-center border border-neutral-700/50">
                {perm.icon}
              </div>
              <div className="space-y-1 min-w-0">
                <h4 className="text-xs font-semibold text-neutral-200">{perm.title}</h4>
                <p className="text-[11px] text-neutral-400 leading-relaxed">
                  {perm.description}
                </p>
                <p className="text-[10px] font-medium text-amber-400/90 uppercase tracking-wider">
                  {perm.reason}
                </p>
              </div>
            </div>
          ))}
        </div>

        <DialogFooter className="sm:justify-between items-center pt-3 border-t border-neutral-800/80 gap-2">
          <p className="text-[10px] text-neutral-500 italic leading-snug max-w-[280px]">
            You can disconnect or manage access at any time.
          </p>
          <div className="flex items-center gap-2">
            {/* {hasConsent && onDisconnect && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onDisconnect();
                  onOpenChange(false);
                }}
                className="text-xs text-red-400 hover:text-red-300 hover:bg-red-950/40 h-8"
              >
                Disconnect
              </Button>
            )} */}
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => onOpenChange(false)}
              className="bg-neutral-900 border-neutral-700 hover:bg-neutral-800 text-neutral-200 text-xs h-8"
            >
              Got it
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
