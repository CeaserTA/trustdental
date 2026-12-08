import type { Appointment, ClinicSettings, Invoice, Patient, User } from "@/api/types";

export interface MockUserRecord extends User {
  password: string;
}

export interface LoginThrottleRecord {
  attempts: number;
  lockedUntil: string | null;
}

export interface PasswordResetToken {
  email: string;
  token: string;
  expiresAt: string;
}

export interface MockDatabase {
  users: MockUserRecord[];
  patients: Patient[];
  appointments: Appointment[];
  invoices: Invoice[];
  settings: ClinicSettings;
  currentUserId: number | null;
  loginThrottle: Record<string, LoginThrottleRecord>;
  passwordResets: PasswordResetToken[];
}

const STORAGE_KEY = "trust_dental_mock_db_v2";

export const DEMO_PASSWORD = "Password123!";

export function createInitialSeed(): MockDatabase {
  const users: MockUserRecord[] = [
    {
      id: 1,
      name: "Kigozi David",
      email: "admin@trustdental.ug",
      phone: "+256 772 200 101",
      role: "admin",
      is_active: true,
      last_login_at: "2026-12-08T07:50:00+03:00",
      password: DEMO_PASSWORD,
    },
    {
      id: 2,
      name: "Dr. Nabukenya Ruth",
      email: "ruth.nabukenya@trustdental.ug",
      phone: "+256 772 200 102",
      role: "dentist",
      is_active: true,
      last_login_at: "2026-12-08T08:00:00+03:00",
      password: DEMO_PASSWORD,
    },
    {
      id: 3,
      name: "Nakato Brenda",
      email: "brenda.nakato@trustdental.ug",
      phone: "+256 772 200 103",
      role: "receptionist",
      is_active: true,
      last_login_at: "2026-12-08T08:05:00+03:00",
      password: DEMO_PASSWORD,
    },
    {
      id: 4,
      name: "Mugisha Ronald",
      email: "ronald.mugisha@trustdental.ug",
      phone: "+256 772 200 104",
      role: "accountant",
      is_active: true,
      last_login_at: "2026-12-08T08:10:00+03:00",
      password: DEMO_PASSWORD,
    },
    {
      id: 5,
      name: "Dr. Ssemogerere Paul",
      email: "paul.ssemogerere@trustdental.ug",
      phone: "+256 772 200 105",
      role: "dentist",
      is_active: true,
      last_login_at: "2026-12-07T16:40:00+03:00",
      password: DEMO_PASSWORD,
    },
    {
      id: 6,
      name: "Dr. Mugisha Ivan",
      email: "ivan.mugisha@trustdental.ug",
      phone: "+256 772 200 106",
      role: "dentist",
      is_active: true,
      last_login_at: "2026-12-07T15:20:00+03:00",
      password: DEMO_PASSWORD,
    },
    {
      id: 7,
      name: "Nambi Sarah",
      email: "sarah.nambi@trustdental.ug",
      phone: "+256 772 200 107",
      role: "receptionist",
      is_active: false,
      last_login_at: "2026-09-18T17:02:00+03:00",
      password: DEMO_PASSWORD,
    },
  ];

  const patients: Patient[] = [
    {
      id: 101,
      patient_number: "TD-000123",
      first_name: "Grace",
      last_name: "Namukasa",
      full_name: "Namukasa Grace",
      date_of_birth: "1992-03-12",
      gender: "female",
      phone: "+256 772 123 456",
      alternative_phone: null,
      email: "grace.namukasa@gmail.com",
      address: "Plot 18, Ntinda Stretcher Road, Kampala",
      occupation: "Accountant",
      national_id: "CF92014102941K",
      notes: "Prefers morning appointments.",
      sms_opt_out: false,
      last_visit_at: "2026-11-24T10:00:00+03:00",
      outstanding_balance: 180000,
      allergies: "Penicillin",
      registered_by: 3,
      created_at: "2025-08-14T09:12:00+03:00",
    },
    {
      id: 102,
      patient_number: "TD-000142",
      first_name: "Moses",
      last_name: "Okello",
      full_name: "Okello Moses",
      date_of_birth: "1997-06-18",
      gender: "male",
      phone: "+256 701 448 912",
      alternative_phone: null,
      email: "moses.okello@yahoo.com",
      address: "Bukoto Street, Kampala",
      occupation: "Civil Engineer",
      national_id: "CM97022104812P",
      notes: null,
      sms_opt_out: false,
      last_visit_at: "2026-12-02T14:30:00+03:00",
      outstanding_balance: 0,
      allergies: null,
      registered_by: 3,
      created_at: "2026-01-10T11:20:00+03:00",
    },
    {
      id: 103,
      patient_number: "TD-000118",
      first_name: "Emmanuel",
      last_name: "Kato",
      full_name: "Kato Emmanuel",
      date_of_birth: "1985-09-04",
      gender: "male",
      phone: "+256 774 889 201",
      alternative_phone: null,
      email: "emmanuel.kato@gmail.com",
      address: "Muyenga Tank Hill, Kampala",
      occupation: "Business Owner",
      national_id: null,
      notes: null,
      sms_opt_out: false,
      last_visit_at: "2026-12-08T08:30:00+03:00",
      outstanding_balance: 0,
      allergies: null,
      registered_by: 3,
      created_at: "2025-06-03T08:45:00+03:00",
    },
    {
      id: 104,
      patient_number: "TD-000109",
      first_name: "Sarah",
      last_name: "Achieng",
      full_name: "Achieng Sarah",
      date_of_birth: "1999-01-22",
      gender: "female",
      phone: "+256 782 310 654",
      alternative_phone: null,
      email: "sarah.achieng@outlook.com",
      address: "Kisaasi Ring Road, Kampala",
      occupation: "Pharmacist",
      national_id: null,
      notes: null,
      sms_opt_out: false,
      last_visit_at: "2026-10-19T11:00:00+03:00",
      outstanding_balance: 95000,
      allergies: "Latex",
      registered_by: 3,
      created_at: "2025-05-11T10:15:00+03:00",
    },
    {
      id: 105,
      patient_number: "TD-000095",
      first_name: "Robert",
      last_name: "Tumwine",
      full_name: "Tumwine Robert",
      date_of_birth: "1974-11-30",
      gender: "male",
      phone: "+256 752 674 110",
      alternative_phone: null,
      email: "r.tumwine@gmail.com",
      address: "Kololo Upper Terrace, Kampala",
      occupation: "Advocate",
      national_id: null,
      notes: null,
      sms_opt_out: false,
      last_visit_at: "2026-11-11T15:00:00+03:00",
      outstanding_balance: 350000,
      allergies: null,
      registered_by: 1,
      created_at: "2024-11-20T09:00:00+03:00",
    },
    {
      id: 106,
      patient_number: "TD-000151",
      first_name: "Betty",
      last_name: "Namatovu",
      full_name: "Namatovu Betty",
      date_of_birth: "2003-04-09",
      gender: "female",
      phone: "+256 776 502 889",
      alternative_phone: null,
      email: null,
      address: "Makerere Kavule, Kampala",
      occupation: "Student",
      national_id: null,
      notes: "New patient.",
      sms_opt_out: false,
      last_visit_at: null,
      outstanding_balance: 0,
      allergies: null,
      registered_by: 3,
      created_at: "2026-12-07T14:20:00+03:00",
    },
    {
      id: 107,
      patient_number: "TD-000134",
      first_name: "Samuel",
      last_name: "Byaruhanga",
      full_name: "Byaruhanga Samuel",
      date_of_birth: "2007-08-15",
      gender: "male",
      phone: "+256 779 219 043",
      alternative_phone: null,
      email: null,
      address: "Naalya Estates, Wakiso",
      occupation: "Student",
      national_id: null,
      notes: "Orthodontic patient.",
      sms_opt_out: false,
      last_visit_at: "2026-11-06T16:00:00+03:00",
      outstanding_balance: 120000,
      allergies: null,
      registered_by: 3,
      created_at: "2025-10-01T12:10:00+03:00",
    },
    {
      id: 108,
      patient_number: "TD-000088",
      first_name: "Esther",
      last_name: "Nabirye",
      full_name: "Nabirye Esther",
      date_of_birth: "1988-02-27",
      gender: "female",
      phone: "+256 704 912 377",
      alternative_phone: null,
      email: "esther.nabirye@gmail.com",
      address: "Bugolobi Flats, Kampala",
      occupation: "Teacher",
      national_id: null,
      notes: null,
      sms_opt_out: false,
      last_visit_at: "2026-11-29T09:00:00+03:00",
      outstanding_balance: 0,
      allergies: null,
      registered_by: 3,
      created_at: "2024-09-12T10:30:00+03:00",
    },
  ];

  const appointments: Appointment[] = [
    {
      id: 501,
      patient_id: 103,
      patient_name: "Kato Emmanuel",
      patient_number: "TD-000118",
      dentist_id: 5,
      dentist_name: "Dr. Ssemogerere Paul",
      starts_at: "2026-12-08T08:30:00+03:00",
      ends_at: "2026-12-08T09:00:00+03:00",
      status: "completed",
      reason: "Routine scaling & polishing",
      notes: null,
      created_by: 3,
    },
    {
      id: 502,
      patient_id: 101,
      patient_name: "Namukasa Grace",
      patient_number: "TD-000123",
      dentist_id: 2,
      dentist_name: "Dr. Nabukenya Ruth",
      starts_at: "2026-12-08T09:00:00+03:00",
      ends_at: "2026-12-08T09:45:00+03:00",
      status: "checked_in",
      reason: "Root canal follow-up (36)",
      notes: "Penicillin allergy noted.",
      created_by: 3,
    },
    {
      id: 503,
      patient_id: 102,
      patient_name: "Okello Moses",
      patient_number: "TD-000142",
      dentist_id: 5,
      dentist_name: "Dr. Ssemogerere Paul",
      starts_at: "2026-12-08T09:30:00+03:00",
      ends_at: "2026-12-08T10:00:00+03:00",
      status: "scheduled",
      reason: "Composite filling (14)",
      notes: null,
      created_by: 3,
    },
    {
      id: 504,
      patient_id: 104,
      patient_name: "Achieng Sarah",
      patient_number: "TD-000109",
      dentist_id: 6,
      dentist_name: "Dr. Mugisha Ivan",
      starts_at: "2026-12-08T10:15:00+03:00",
      ends_at: "2026-12-08T10:45:00+03:00",
      status: "scheduled",
      reason: "Molar extraction review",
      notes: null,
      created_by: 3,
    },
    {
      id: 505,
      patient_id: 105,
      patient_name: "Tumwine Robert",
      patient_number: "TD-000095",
      dentist_id: 2,
      dentist_name: "Dr. Nabukenya Ruth",
      starts_at: "2026-12-08T11:00:00+03:00",
      ends_at: "2026-12-08T11:30:00+03:00",
      status: "cancelled",
      reason: "Crown cementation (21)",
      notes: "Patient requested reschedule.",
      created_by: 3,
    },
    {
      id: 506,
      patient_id: 106,
      patient_name: "Namatovu Betty",
      patient_number: "TD-000151",
      dentist_id: 6,
      dentist_name: "Dr. Mugisha Ivan",
      starts_at: "2026-12-09T09:00:00+03:00",
      ends_at: "2026-12-09T09:30:00+03:00",
      status: "confirmed",
      reason: "New patient consultation",
      notes: null,
      created_by: 3,
    },
    {
      id: 507,
      patient_id: 107,
      patient_name: "Byaruhanga Samuel",
      patient_number: "TD-000134",
      dentist_id: 5,
      dentist_name: "Dr. Ssemogerere Paul",
      starts_at: "2026-12-09T14:00:00+03:00",
      ends_at: "2026-12-09T14:30:00+03:00",
      status: "scheduled",
      reason: "Orthodontic wire adjustment",
      notes: null,
      created_by: 3,
    },
  ];

  const invoices: Invoice[] = [
    {
      id: 245,
      invoice_number: "INV-000245",
      patient_id: 101,
      patient_name: "Namukasa Grace",
      patient_number: "TD-000123",
      visit_id: 301,
      issued_at: "2026-11-24T10:10:00+03:00",
      due_date: "2026-12-15",
      subtotal: 560000,
      discount_amount: 0,
      discount_reason: null,
      insurance_amount: 280000,
      total: 280000,
      amount_paid: 100000,
      balance: 180000,
      status: "partially_paid",
      items: [
        {
          id: 1,
          service_id: 1,
          treatment_plan_item_id: null,
          description: "Root canal therapy — Stage 1",
          tooth_number: "36",
          quantity: 1,
          unit_price: 450000,
          line_total: 450000,
        },
        {
          id: 2,
          service_id: 2,
          treatment_plan_item_id: null,
          description: "Periapical X-ray",
          tooth_number: "36",
          quantity: 2,
          unit_price: 35000,
          line_total: 70000,
        },
        {
          id: 3,
          service_id: 3,
          treatment_plan_item_id: null,
          description: "Temporary dressing & medication",
          tooth_number: "36",
          quantity: 1,
          unit_price: 40000,
          line_total: 40000,
        },
      ],
      payments: [
        {
          id: 812,
          receipt_number: "RCP-000812",
          invoice_id: 245,
          patient_id: 101,
          amount: 100000,
          method: "mobile_money",
          reference: "MTN +256 772 123 456",
          paid_at: "2026-11-24T10:15:00+03:00",
          received_by: 3,
          received_by_name: "Nakato Brenda",
          notes: null,
        },
      ],
    },
  ];

  const settings: ClinicSettings = {
    clinic_name: "Trust Dental",
    branch_name: "Kololo, Kampala",
    address: "Plot 12, Acacia Avenue, Kololo, Kampala",
    phone: "+256 772 200 100",
    currency: "UGX",
    working_hours: "Mon–Sat · 08:00–17:00",
    default_appointment_minutes: 30,
    discount_approval_limit: 50000,
    invoice_footer: "Thank you for trusting Trust Dental Clinic. Payment due within 14 days.",
  };

  return {
    users,
    patients,
    appointments,
    invoices,
    settings,
    currentUserId: 3, // Default signed-in user for immediate demo inspection: Receptionist (Nakato Brenda)
    loginThrottle: {},
    passwordResets: [],
  };
}

export function loadMockDb(): MockDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createInitialSeed();
      saveMockDb(seed);
      return seed;
    }
    return JSON.parse(raw) as MockDatabase;
  } catch {
    return createInitialSeed();
  }
}

export function saveMockDb(db: MockDatabase): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function resetMockDb(): MockDatabase {
  const seed = createInitialSeed();
  saveMockDb(seed);
  return seed;
}

export function stripPassword(user: MockUserRecord): User {
  const { password: _password, ...safe } = user;
  return safe;
}
