// L-022: middleware signs a suspended person out and sends them here
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/config", () => ({ serverConfig: { supportEmail: "help@example.test" } }));

import Page from "@/app/(auth)/suspended/page";

describe("/suspended", () => {
  it("explains what happened and how to contact support", () => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1, name: "Account suspended" })).toBeInTheDocument();
    expect(screen.getByText(/you have been signed out/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "help@example.test" })).toHaveAttribute(
      "href",
      "mailto:help@example.test"
    );
  });
});
