export interface Result<T = undefined> {
  ok: boolean;
  message: string;
  data?: T;
}
