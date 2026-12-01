import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AnalyzeProvider } from "@/components/analyze/analyze-provider";
import { AppSidebar } from "@/components/app-sidebar";
import { AssistantProvider } from "@/components/assistant/assistant-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Contract Risk Review", template: "%s · Contract Risk Review" },
  description: "Legal-BERT clause detection and four-signal risk triage on CUAD contracts.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TooltipProvider delayDuration={150}>
          <AnalyzeProvider>
            <AssistantProvider>
              <SidebarProvider>
                <AppSidebar />
                <SidebarInset>{children}</SidebarInset>
              </SidebarProvider>
            </AssistantProvider>
          </AnalyzeProvider>
        </TooltipProvider>
        <Toaster />
      </body>
    </html>
  );
}
