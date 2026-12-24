import { Facts } from "@/components/landing/Facts";
import { Footer } from "@/components/landing/Footer";
import { Header } from "@/components/landing/Header";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Product } from "@/components/landing/Product";
import { Sources } from "@/components/landing/Sources";

// Static. middleware.ts sends signed-in users to the dashboard.
export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <HowItWorks />
        <Product />
        <Sources />
        <Facts />
      </main>
      <Footer />
    </>
  );
}
