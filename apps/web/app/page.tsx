import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Facts } from "@/components/landing/Facts";
import { Footer } from "@/components/landing/Footer";
import { Header } from "@/components/landing/Header";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Product } from "@/components/landing/Product";
import { Sources } from "@/components/landing/Sources";

export default async function Home() {
  const { userId } = await auth();

  if (userId) {
    redirect("/dashboard");
  }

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
