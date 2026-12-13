import Image from "next/image";
import Link from "next/link";

const clubPhone = "+963 947 823 402";
const digits = clubPhone.replace(/\D/g, "");
const message = encodeURIComponent("مرحباً KO، أريد الاستفسار عن التسجيل.");

export default function Contact() {
  return <main className="ko-site">
    <header className="ko-nav">
      <Link href="/" className="ko-brand"><Image src="/ko-logo.png" alt="KO" width={48} height={48}/><span>KO<span>•</span></span></Link>
      <Link className="ko-login" href="/">الرئيسية</Link>
    </header>
    <section className="ko-section intro">
      <p className="ko-kicker">تواصل معنا</p>
      <h1>ابدأ أول حصة لك مع KO.</h1>
      <p>للاستفسار عن الدورات أو التسجيل أو المنتجات، تواصل مع استقبال النادي عبر واتساب.</p>
      <a className="ko-btn primary" href={`https://wa.me/${digits}?text=${message}`}>مراسلة واتساب</a>
      <p>أو اتصل بنا على <a dir="ltr" href={`tel:+${digits}`}>{clubPhone}</a></p>
    </section>
  </main>;
}
