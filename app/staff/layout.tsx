import StaffNav from '@/components/staff/StaffNav';

/** The frame of every staff page (T-136), so that each one has the way home and out, whatever it shows. */
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="site-main">
      <div className="container staff">
        <StaffNav />
        {children}
      </div>
    </main>
  );
}
