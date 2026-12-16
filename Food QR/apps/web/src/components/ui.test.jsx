import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Badge,
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  FoodMark,
  InlineAlert,
  Input,
  Modal,
  Segmented,
  Stepper,
} from './ui.jsx';

describe('Button', () => {
  it('calls onClick and stays keyboard accessible', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save changes</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('disables itself while loading and ignores clicks', () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Sending…
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Sending…' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('does not fire when disabled', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Disabled
      </Button>,
    );
    expect(screen.getByRole('button', { name: 'Disabled' })).toBeDisabled();
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('FoodMark and Badge', () => {
  it('labels veg, non-veg, egg and other markers for assistive tech', () => {
    const { rerender } = render(<FoodMark type="VEG" />);
    expect(screen.getByLabelText('Vegetarian')).toBeInTheDocument();
    rerender(<FoodMark type="NON_VEG" />);
    expect(screen.getByLabelText('Non-vegetarian')).toBeInTheDocument();
    rerender(<FoodMark type="EGG" />);
    expect(screen.getByLabelText('Contains egg')).toBeInTheDocument();
    rerender(<FoodMark type="OTHER" />);
    expect(screen.getByLabelText('Other')).toBeInTheDocument();
  });

  it('renders badge text', () => {
    render(<Badge tone="success">Paid</Badge>);
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });
});

describe('Stepper', () => {
  it('increments and decrements within min/max bounds', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Stepper value={1} min={0} max={2} onChange={onChange} label="Paneer Tikka Full" />);
    await userEvent.click(screen.getByRole('button', { name: 'Increase Paneer Tikka Full' }));
    expect(onChange).toHaveBeenLastCalledWith(2);
    await userEvent.click(screen.getByRole('button', { name: 'Decrease Paneer Tikka Full' }));
    expect(onChange).toHaveBeenLastCalledWith(0);

    rerender(<Stepper value={2} min={0} max={2} onChange={onChange} label="Paneer Tikka Full" />);
    expect(screen.getByRole('button', { name: 'Increase Paneer Tikka Full' })).toBeDisabled();
    rerender(<Stepper value={0} min={0} max={2} onChange={onChange} label="Paneer Tikka Full" />);
    expect(screen.getByRole('button', { name: 'Decrease Paneer Tikka Full' })).toBeDisabled();
  });

  it('disables both controls when disabled', () => {
    render(<Stepper value={1} min={0} max={5} disabled onChange={() => {}} label="Quantity" />);
    expect(screen.getByRole('button', { name: 'Increase Quantity' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease Quantity' })).toBeDisabled();
  });
});

describe('Segmented', () => {
  it('marks the active option and reports changes', async () => {
    const onChange = vi.fn();
    render(
      <Segmented
        ariaLabel="Filter by payment"
        value="ALL"
        onChange={onChange}
        options={[
          { value: 'ALL', label: 'All', count: 4 },
          { value: 'UNPAID', label: 'Unpaid', count: 2 },
        ]}
      />,
    );
    expect(screen.getByRole('group', { name: 'Filter by payment' })).toBeInTheDocument();
    const all = screen.getByRole('button', { name: /All/ });
    const unpaid = screen.getByRole('button', { name: /Unpaid/ });
    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(unpaid).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(unpaid);
    expect(onChange).toHaveBeenCalledWith('UNPAID');
  });
});

describe('Field and InlineAlert', () => {
  it('associates labels, hints and errors with inputs', () => {
    render(
      <Field label="Email address" htmlFor="email" required hint="We never share it." error="Enter a valid email address.">
        <Input id="email" invalid />
      </Field>,
    );
    const input = screen.getByLabelText(/Email address/);
    expect(input).toHaveAttribute('id', 'email');
    expect(input).toHaveClass('input-error');
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    // Hint is replaced by the error while invalid.
    expect(screen.queryByText('We never share it.')).not.toBeInTheDocument();
  });

  it('uses alert semantics for danger and status for other tones', () => {
    const { rerender } = render(<InlineAlert tone="danger">Something failed</InlineAlert>);
    expect(screen.getByRole('alert')).toHaveTextContent('Something failed');
    rerender(
      <InlineAlert tone="success" title="Saved">
        Settings updated
      </InlineAlert>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    expect(screen.getByRole('status')).toHaveTextContent('Settings updated');
  });
});

describe('ErrorState', () => {
  it('shows the message and wires the retry button', async () => {
    const onRetry = vi.fn();
    render(<ErrorState title="Could not load tickets" message="Check your connection." onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load tickets');
    expect(screen.getByText('Check your connection.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('Modal and ConfirmDialog', () => {
  it('renders nothing when closed and a labelled dialog when open', () => {
    const { rerender } = render(
      <Modal open={false} onClose={() => {}} title="Hidden">
        body
      </Modal>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(
      <Modal open onClose={() => {}} title="Settle ticket" description="Only the selected ticket is marked paid.">
        <p>Body content</p>
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Settle ticket' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Only the selected ticket is marked paid.')).toBeInTheDocument();
    expect(screen.getByText('Body content')).toBeInTheDocument();
  });

  it('closes via the close button and the Escape key', async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Dish details">
        body
      </Modal>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('wires confirm and cancel actions in ConfirmDialog', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDialog open onClose={onClose} onConfirm={onConfirm} title="Regenerate QR?" confirmLabel="Regenerate QR" cancelLabel="Keep old QR">
        Old prints stop working immediately.
      </ConfirmDialog>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Regenerate QR' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Keep old QR' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
