import { useState } from 'react';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogClose
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { 
  Select, 
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '../ui/select';
import { Sparkles, X, Loader2, Rocket } from 'lucide-react';

interface CreateEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called with the form data — can be async (returns a promise). */
  onCreate: (eventData: { name: string; description?: string; type?: string }) => void | Promise<void>;
  /** When true, the submit button shows a spinner and the form is disabled. */
  isCreating?: boolean;
}

export function CreateEventModal({ isOpen, onClose, onCreate, isCreating = false }: CreateEventModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState('Conference');
  const [description, setDescription] = useState('');

  const resetForm = () => {
    setName('');
    setType('Conference');
    setDescription('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreate({ 
      name, 
      type: type || undefined, 
      description: description || undefined,
    });
    // Reset form after successful creation
    resetForm();
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      resetForm();
      onClose();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-[480px] p-0 overflow-hidden border-neutral-800 bg-neutral-950 shadow-2xl rounded-3xl">
        {/* Custom Close Button */}
        <DialogClose
          render={
            <button className="absolute right-5 top-5 p-2 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-neutral-100 transition-colors cursor-pointer z-50" />
          }
        >
          <X className="h-4 w-4" />
        </DialogClose>

        <DialogHeader className="p-6 pb-4 flex flex-col gap-1 border-b border-neutral-800/60">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold tracking-tight text-neutral-100">Start a New Event</DialogTitle>
              <DialogDescription className="text-neutral-400 mt-0.5 text-xs">
                Fill in the details to generate your collaborative event space.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          <fieldset disabled={isCreating} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name" className="text-xs font-bold uppercase tracking-wider text-neutral-400 ml-0.5">
                Event Name
              </Label>
              <Input 
                id="name" 
                placeholder="Enter a memorable name for your event" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-11 bg-neutral-900/60 border-neutral-800 focus:border-amber-500/50 transition-all rounded-xl px-4 text-sm placeholder:text-neutral-500"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="type" className="text-xs font-bold uppercase tracking-wider text-neutral-400 ml-0.5">
                Event Type
              </Label>
              <Select value={type} onValueChange={(val) => setType(val || '')} required>
                <SelectTrigger id="type" className="h-11 bg-neutral-900/60 border-neutral-800 focus:border-amber-500/40 transition-all rounded-xl px-4 text-sm w-full">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent className="bg-neutral-900 border-neutral-800 rounded-xl shadow-2xl p-1">
                  <SelectItem value="Conference" className="cursor-pointer rounded-lg py-1.5 px-3 text-sm">Conference</SelectItem>
                  <SelectItem value="Hackathon" className="cursor-pointer rounded-lg py-1.5 px-3 text-sm">Hackathon</SelectItem>
                  <SelectItem value="Workshop" className="cursor-pointer rounded-lg py-1.5 px-3 text-sm">Workshop</SelectItem>
                  <SelectItem value="Meetup" className="cursor-pointer rounded-lg py-1.5 px-3 text-sm">Meetup</SelectItem>
                  <SelectItem value="Exhibition" className="cursor-pointer rounded-lg py-1.5 px-3 text-sm">Exhibition</SelectItem>
                  <SelectItem value="Celebration" className="cursor-pointer rounded-lg py-1.5 px-3 text-sm">Celebration & Party</SelectItem>
                  <SelectItem value="Other" className="cursor-pointer rounded-lg py-1.5 px-3 text-sm">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="description" className="text-xs font-bold uppercase tracking-wider text-neutral-400 ml-0.5">
                Event Description
              </Label>
              <Textarea 
                id="description" 
                placeholder="Describe your event objective, audience, and key highlights..." 
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-[110px] bg-neutral-900/60 border-neutral-800 focus:border-amber-500/50 transition-all rounded-xl p-4 resize-none text-sm leading-relaxed placeholder:text-neutral-500"
                required
              />
            </div>
          </fieldset>

          <div className="pt-3 flex flex-col-reverse sm:flex-row gap-3">
            <Button 
              type="button" 
              variant="outline" 
              onClick={() => {
                resetForm();
                onClose();
              }}
              disabled={isCreating}
              className="h-11 flex-1 border-neutral-800 hover:bg-neutral-900 text-neutral-300 font-semibold rounded-xl text-sm"
            >
              Cancel
            </Button>
            <Button 
              type="submit" 
              disabled={isCreating || !name.trim()}
              className="h-11 flex-[1.5] bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold shadow-lg shadow-amber-500/10 transition-all rounded-xl flex items-center justify-center gap-2 group text-sm"
            >
              {isCreating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Creating…</span>
                </>
              ) : (
                <>
                  <span>Create Event Space</span>
                  <Rocket className="h-4 w-4 fill-current group-hover:scale-110 transition-transform duration-300" />
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
