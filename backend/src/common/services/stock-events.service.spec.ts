import { StockEventsService } from './stock-events.service';

it('completes active SSE event sources when the application shuts down', () => {
  const events = new StockEventsService();
  const complete = jest.fn();
  const subscription = events.stream().subscribe({ complete });
  events.onModuleDestroy();
  expect(complete).toHaveBeenCalledTimes(1);
  expect(subscription.closed).toBe(true);
});
