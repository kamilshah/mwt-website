import { fireEvent, render, screen } from '@testing-library/react';
import GiftAidEstimator from './GiftAidEstimator';

describe('GiftAidEstimator', () => {
  it('adds 25p per £1', () => {
    render(<GiftAidEstimator />);
    expect(screen.getByRole('status')).toHaveTextContent('Gift Aid adds £5.00, so your gift is worth £25.00.');
    fireEvent.change(screen.getByLabelText('Your donation (£)'), { target: { value: '100' } });
    expect(screen.getByRole('status')).toHaveTextContent('Gift Aid adds £25.00, so your gift is worth £125.00.');
  });

  it('asks for a valid amount', () => {
    render(<GiftAidEstimator />);
    fireEvent.change(screen.getByLabelText('Your donation (£)'), { target: { value: '-5' } });
    expect(screen.getByRole('status')).toHaveTextContent('Enter an amount of £0 or more.');
  });
});
