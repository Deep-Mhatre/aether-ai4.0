import React from "react";

export const dynamic = "force-dynamic";

const layout = ({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) => {
  return <div className="mt-16">{children}</div>;
};

export default layout;
