import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/common/Modal';

describe('Modal', () => {
  it('keeps focus in an input while typing even when onClose is an inline arrow function', async () => {
    const user = userEvent.setup();
    const closedSpy = vi.fn();

    function ControlledModalHost() {
      const [open, setOpen] = useState(true);
      const [value, setValue] = useState('');
      return (
        <Modal
          open={open}
          onClose={() => {
            closedSpy(value);
            setOpen(false);
          }}
          title="Edit vehicle details"
        >
          <label htmlFor="modal-model">Model</label>
          <input
            id="modal-model"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </Modal>
      );
    }

    render(<ControlledModalHost />);

    const input = screen.getByLabelText('Model');
    await user.click(input);
    await user.type(input, 'Sedan X 2026');

    expect(input).toHaveValue('Sedan X 2026');
    expect(input).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(closedSpy).toHaveBeenCalledWith('Sedan X 2026');
  });
});
