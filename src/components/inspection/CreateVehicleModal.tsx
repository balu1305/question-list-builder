import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/common/Alert';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/common/Input';
import { Modal } from '@/components/common/Modal';
import { Textarea } from '@/components/common/Textarea';
import { getErrorMessage } from '@/lib/errors';
import { isValidVin, parseVinInput } from '@/lib/inspection-utils';
import { createOrGetInspection } from '@/services/inspection.service';
import { guestCreateOrGetInspection } from '@/services/inspection-participant.service';
import type { InspectionParticipantIdentity } from '@/types/inspection';

export interface CreatedVehicleResult {
  id: string;
  vin: string;
  created: boolean;
}

export function CreateVehicleModal({
  open,
  onClose,
  onCompleted,
  guestParticipant = null,
}: {
  open: boolean;
  onClose: () => void;
  onCompleted: (results: CreatedVehicleResult[], failures: string[]) => void;
  guestParticipant?: InspectionParticipantIdentity | null;
}) {
  const [vinInput, setVinInput] = useState('');
  const [model, setModel] = useState('');
  const [productionLine, setProductionLine] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldErrors([]);

    const vins = parseVinInput(vinInput);
    if (vins.length === 0) {
      setError('Enter at least one VIN or vehicle number.');
      return;
    }
    const invalid = vins.filter((vin) => !isValidVin(vin));
    if (invalid.length > 0) {
      setError(
        `Invalid VIN / vehicle number: ${invalid.join(', ')}. Use 3–32 letters, numbers or hyphens.`,
      );
      return;
    }

    setSubmitting(true);
    const results: CreatedVehicleResult[] = [];
    const failures: string[] = [];
    for (const vin of vins) {
      try {
        const result = guestParticipant
          ? await guestCreateOrGetInspection(
              {
                vin,
                model: model.trim() || null,
                productionLine: productionLine.trim() || null,
                notes: notes.trim() || null,
              },
              guestParticipant,
            )
          : await createOrGetInspection({
              vin,
              model: model.trim() || null,
              productionLine: productionLine.trim() || null,
              notes: notes.trim() || null,
            });
        results.push({ id: result.inspection.id, vin: result.inspection.vin, created: result.created });
      } catch (caught) {
        failures.push(
          `${vin}: ${getErrorMessage(caught, 'Could not add this vehicle.')}`,
        );
      }
    }
    setSubmitting(false);

    if (results.length > 0 || failures.length > 0) {
      onCompleted(results, failures);
    }
    if (failures.length > 0) {
      setFieldErrors(failures);
      if (results.length === 0) {
        setError('None of the vehicles could be added. Check the details and try again.');
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="Add vehicles"
      description="Enter one or more VINs / vehicle numbers. Each new VIN gets its own 54-checkpoint sheet; existing VINs open their saved inspection."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="create-vehicle-form" loading={submitting} loadingText="Adding…">
            Add vehicle{parseVinInput(vinInput).length > 1 ? 's' : ''}
          </Button>
        </>
      }
    >
      <form id="create-vehicle-form" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {fieldErrors.length > 0 ? (
          <Alert tone="error" title="Some vehicles were not added">
            <ul className="list-disc space-y-0.5 pl-4 text-xs">
              {fieldErrors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <FormField
          label="VIN / Vehicle number"
          htmlFor="add-vehicle-vin"
          hint="One per line or comma-separated. Duplicate VINs are ignored and existing inspections are reused."
        >
          <Textarea
            id="add-vehicle-vin"
            value={vinInput}
            onChange={(event) => setVinInput(event.target.value)}
            placeholder={'e.g. 1HGCM82633A004352\nMH12AB1234'}
            className="min-h-[96px] font-mono uppercase tracking-wide"
            autoCapitalize="characters"
            spellCheck={false}
            required
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Model" htmlFor="add-vehicle-model" optional>
            <Input
              id="add-vehicle-model"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder="e.g. Sedan X"
              maxLength={100}
            />
          </FormField>
          <FormField label="Production line" htmlFor="add-vehicle-line" optional>
            <Input
              id="add-vehicle-line"
              value={productionLine}
              onChange={(event) => setProductionLine(event.target.value)}
              placeholder="e.g. Line A"
              maxLength={100}
            />
          </FormField>
        </div>

        <FormField label="Notes" htmlFor="add-vehicle-notes" optional>
          <Textarea
            id="add-vehicle-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Anything the inspection team should know about these vehicles."
            maxLength={2000}
            className="min-h-[72px]"
          />
        </FormField>
      </form>
    </Modal>
  );
}
