import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
}

export interface DemoCompany {
  id: string;
  name: string;
  slug: string;
}

export interface DemoBranch {
  id: string;
  companyId: string;
  name: string;
  slug: string;
  city: string;
}

export interface DemoProbe {
  id: string;
  companyId: string;
  branchId: string;
  label: string;
  createdAt: string;
}

export interface DemoStateResponse {
  company: DemoCompany;
  branches: DemoBranch[];
  probes: DemoProbe[];
}

export interface CreateProbeRequest {
  label: string;
  branchId: string;
}

@Injectable({ providedIn: 'root' })
export class ApiClientService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api';

  health(): Observable<HealthResponse> {
    return this.http.get<HealthResponse>(`${this.baseUrl}/health`).pipe(catchError(this.handleError));
  }

  demoState(): Observable<DemoStateResponse> {
    return this.http.get<DemoStateResponse>(`${this.baseUrl}/demo/state`).pipe(catchError(this.handleError));
  }

  createProbe(request: CreateProbeRequest): Observable<DemoProbe> {
    return this.http
      .post<DemoProbe>(`${this.baseUrl}/demo/probes`, request)
      .pipe(catchError(this.handleError));
  }

  private handleError(error: HttpErrorResponse): Observable<never> {
    const message = typeof error.error?.message === 'string' ? error.error.message : 'HTTP request failed';
    return throwError(() => new Error(message));
  }
}
