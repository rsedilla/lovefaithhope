import { PageHead } from '@/components/Crumbs';
import { Flag } from '@/components/Flag';
import { Icon } from '@/components/Icon';
import { pageMetadata } from '@/content/seo';

export const metadata = pageMetadata('/about/vision');

// Vision and mission: the clinic owner's own text, received 2026-12-10, shown as she sent it with one missing
// space added and nothing else changed. Do not edit, shorten or reword it here. It stays NEEDS SLP APPROVAL until
// she signs it off (SKILL.md §14.1, §14.17). The value texts are still to come from her.
const VISION =
  'A leading Speech Therapy Clinic and Expert in Parent Coaching, Training, and Empowerment, delivering services remotely to Families of Children with Complex Communication Needs';
const MISSION =
  'To deliver high-quality and accessible Online and Face-to-Face Speech Therapy services to parents and families of children with complex communication needs that is based on the Parent Coaching Model';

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
              <b>The clinic owner&apos;s own text.</b> Shown as she sent it, and waiting for her final sign-off.{' '}
              <Flag kind="slp" />
            </p>
          </div>
        </div>
        <div className="cols2 mt-6">
          <div className="prose">
            <h2>Our vision</h2>
            <p className="pull" data-owner-text="vision">
              {VISION}
            </p>
            <h2>Our mission</h2>
            <p data-owner-text="mission">{MISSION}</p>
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
