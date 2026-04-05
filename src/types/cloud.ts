export type CloudProvider = "aws" | "gcp" | "azure";

export const CLOUD_LABELS: Record<CloudProvider, string> = {
  aws: "Amazon Web Services",
  gcp: "Google Cloud Platform",
  azure: "Microsoft Azure",
};
