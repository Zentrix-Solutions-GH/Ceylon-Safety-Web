import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/bank/slips", () => ({
  uploadBankSlip: vi.fn(),
}));

import { SlipUpload } from "@/components/checkout/SlipUpload";
import { uploadBankSlip } from "@/lib/bank/slips";

const mockUploadBankSlip = vi.mocked(uploadBankSlip);

const ORDER_ID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

function makeFile(name: string, type: string, sizeBytes: number) {
  const content = new Uint8Array(sizeBytes);
  return new File([content], name, { type });
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── EC1: wrong file type ─────────────────────────────────────────────────────

describe("EC1: wrong file type rejected client-side", () => {
  it("shows type error and does not call uploadBankSlip for a .txt file", async () => {
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.txt", "text/plain", 100);
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/Only JPEG, PNG, or PDF/i)).toBeInTheDocument();
    expect(mockUploadBankSlip).not.toHaveBeenCalled();
  });

  it("shows type error for a .gif file", async () => {
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.gif", "image/gif", 100);
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/Only JPEG, PNG, or PDF/i)).toBeInTheDocument();
    expect(mockUploadBankSlip).not.toHaveBeenCalled();
  });

  it("accepts a JPEG file without a type error", async () => {
    mockUploadBankSlip.mockResolvedValue({ ok: true });
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.jpg", "image/jpeg", 100);
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(mockUploadBankSlip).toHaveBeenCalled());
    expect(screen.queryByText(/Only JPEG/i)).toBeNull();
  });
});

// ─── EC2: oversized file ──────────────────────────────────────────────────────

describe("EC2: oversized file rejected client-side", () => {
  it("shows size error for a file over 6 MB", async () => {
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.pdf", "application/pdf", 7 * 1024 * 1024); // 7 MB
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/under 6 MB/i)).toBeInTheDocument();
    expect(mockUploadBankSlip).not.toHaveBeenCalled();
  });

  it("accepts a file of exactly 6 MB", async () => {
    mockUploadBankSlip.mockResolvedValue({ ok: true });
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.pdf", "application/pdf", 6 * 1024 * 1024);
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(mockUploadBankSlip).toHaveBeenCalled());
    expect(screen.queryByText(/under 6 MB/i)).toBeNull();
  });
});

// ─── AC4 happy path ───────────────────────────────────────────────────────────

describe("AC4 + AC5: successful upload", () => {
  it("calls uploadBankSlip with orderId and FormData, then shows success state", async () => {
    mockUploadBankSlip.mockResolvedValue({ ok: true });
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.jpg", "image/jpeg", 1000);
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() =>
      expect(screen.getByText(/Slip received/i)).toBeInTheDocument()
    );
    expect(mockUploadBankSlip).toHaveBeenCalledWith(ORDER_ID, expect.any(FormData));
    expect(screen.queryByLabelText(/Choose file/i)).toBeNull();
  });
});

// ─── AC11: rate_limited ───────────────────────────────────────────────────────

describe("AC11: rate_limited response", () => {
  it("shows rate limited message when server returns rate_limited", async () => {
    mockUploadBankSlip.mockResolvedValue({ ok: false, code: "rate_limited" });
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.png", "image/png", 1000);
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/Too many uploads/i)).toBeInTheDocument();
  });
});

// ─── AC12: slip_invalid ───────────────────────────────────────────────────────

describe("AC12: slip_invalid response", () => {
  it("shows invalid file message when server returns slip_invalid", async () => {
    mockUploadBankSlip.mockResolvedValue({ ok: false, code: "slip_invalid" });
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.pdf", "application/pdf", 1000);
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/Invalid file/i)).toBeInTheDocument();
  });

  it("shows generic upload failed for other server errors", async () => {
    mockUploadBankSlip.mockResolvedValue({ ok: false, code: "validation_failed" });
    render(<SlipUpload orderId={ORDER_ID} />);
    const input = screen.getByLabelText(/Choose file/i) as HTMLInputElement;
    const file = makeFile("slip.pdf", "application/pdf", 1000);
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/Upload failed/i)).toBeInTheDocument();
  });
});
