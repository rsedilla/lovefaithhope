import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/about/vision');

// Vision and mission: drafts for the clinic owner (SKILL.md §14.17, NEEDS SLP APPROVAL).
// "Across the Philippines" is NEEDS CLINIC APPROVAL (§16.52). The value texts are hers.
const VALUES = [
  { name: 'Love', cls: 'value' },
  { name: 'Faith', cls: 'value v2' },
  { name: 'Hope', cls: 'value v3' },
] as const;

export default function VisionPage() {
  return (
    <>
      <PageHead
        crumbs={[{ label: 'Vision and mission' }]}
        title="Vision and mission"
        lede="Training Parents, Empowering Families."
      />
      <div className="wrap page-body">
        <div className="callout">
          <Icon name="alert" />
          <div>
            <p>
              <b>Draft for the clinic owner.</b> She replaces or approves every line on this page. <Flag kind="slp" />
            </p>
          </div>
        </div>
        <div className="cols2 mt-6">
          <div className="prose">
            <h2>Our vision</h2>
            <p className="pull">Families across the Philippines who feel confident helping their loved ones communicate.</p>
            <p>
              <Flag kind="clinic" /> (&quot;across the Philippines&quot;)
            </p>
            <h2>Our mission</h2>
            <p>
              To coach parents and caregivers, and to give individualized speech therapy for children, and communication
              support for children and adults, face-to-face in Binondo and online by Zoom.
            </p>
          </div>
        </div>
        <h2 className="sec-title">What our name means to us</h2>
        <div className="values">
          {VALUES.map((v) => (
            <div className={v.cls} key={v.name}>
              <h3>{v.name}</h3>
              <p>
                Clinic owner&apos;s words. <Flag kind="clinic" />
              </p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
