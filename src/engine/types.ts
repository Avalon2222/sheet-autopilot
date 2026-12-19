export type Lang = "id" | "en";

export interface Product {
  sku: string;
  name: string;
  /** Pack size shown next to the name, e.g. "250 g". */
  unit: string;
  price: number;
  stock: number;
  /** When stock falls to this level, the owner gets an alert. */
  reorderPoint: number;
  /** Days the supplier needs to deliver green beans or packaging. */
  leadDays: number;
}

export interface Customer {
  id: string;
  name: string;
  kind: "cafe" | "reseller" | "office";
  city: string;
  phone: string;
  email: string;
  /** Payment terms in days. */
  termsDays: number;
}

export interface OrderLine {
  sku: string;
  qty: number;
}

export type OrderStatus = "new" | "done" | "held";
export type Channel = "whatsapp" | "form" | "marketplace";

export interface Shortage {
  sku: string;
  need: number;
  have: number;
}

export interface Order {
  no: string;
  at: number;
  customerId: string;
  lines: OrderLine[];
  channel: Channel;
  status: OrderStatus;
  invoiceNo?: string;
  shortages?: Shortage[];
}

export interface InvoiceLine {
  sku: string;
  name: string;
  qty: number;
  price: number;
  amount: number;
}

export interface Invoice {
  no: string;
  orderNo: string;
  customerId: string;
  issuedAt: number;
  dueAt: number;
  lines: InvoiceLine[];
  total: number;
  paidAt?: number;
  /** Whether the thank-you message for the payment has gone out. */
  thanked?: boolean;
  /** Timestamps of payment reminders sent. */
  reminders: number[];
}

export interface Recap {
  day: string;
  orders: number;
  held: number;
  items: number;
  revenue: number;
  prevRevenue: number;
  avg7: number;
  top: { sku: string; name: string; qty: number }[];
  paidCount: number;
  paidAmount: number;
  receivable: number;
  overdueCount: number;
  overdueAmount: number;
  lowStock: { sku: string; name: string; stock: number }[];
  savedMinutes: number;
}

export type Message =
  | { kind: "order-confirm"; orderNo: string; invoiceNo: string; total: number; dueAt: number }
  | { kind: "invoice-email"; invoiceNo: string }
  | { kind: "order-held"; orderNo: string; customerId: string; shortages: Shortage[] }
  | { kind: "order-released"; orderNo: string; customerId: string; invoiceNo: string }
  | { kind: "low-stock"; sku: string; stock: number; reorderPoint: number; suggest: number; daysLeft: number | null }
  | { kind: "payment-reminder"; invoiceNo: string; total: number; dueAt: number; overdueDays: number }
  | { kind: "payment-thanks"; invoiceNo: string; total: number }
  | { kind: "daily-recap"; recap: Recap };

export type NotifyChannel = "wa-owner" | "wa-customer" | "email";

export interface Notification {
  id: number;
  at: number;
  channel: NotifyChannel;
  /** "owner" or a customer id. */
  to: string;
  msg: Message;
}

export type Trigger = "sheet-change" | "hourly" | "daily" | "manual";

export type StepKind = "read" | "validate" | "stock" | "invoice" | "notify" | "held" | "alert" | "reminder" | "recap" | "idle";

export interface Step {
  kind: StepKind;
  params: Record<string, string | number>;
}

export interface Run {
  id: number;
  at: number;
  trigger: Trigger;
  steps: Step[];
  /** Simulated processing time in milliseconds. */
  ms: number;
}

export interface State {
  version: 1;
  now: number;
  products: Product[];
  customers: Customer[];
  orders: Order[];
  invoices: Invoice[];
  notifications: Notification[];
  runs: Run[];
  /** WIB day keys whose recap has gone out. */
  recapDone: string[];
  /** sku -> WIB day key of the last low-stock alert. */
  lowStockAlerted: Record<string, string>;
  /** WIB day key -> manual minutes saved by the automation that day. */
  saved: Record<string, number>;
  seq: { order: number; invoice: number; notif: number; run: number };
}
