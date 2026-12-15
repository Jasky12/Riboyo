export interface Company {
  id: string;
  name: string;
  slug: string;
}

export interface Branch {
  id: string;
  companyId: string;
  name: string;
  slug: string;
  city: string;
}

export interface Probe {
  id: string;
  companyId: string;
  branchId: string;
  label: string;
  createdAt: string;
}

export interface SeedData {
  companies: Company[];
  branches: Branch[];
  probes: Probe[];
}

export interface DemoState {
  company: Company;
  branches: Branch[];
  probes: Probe[];
}

export interface CreateProbeInput {
  label: string;
  companyId: string;
  branchId: string;
}
