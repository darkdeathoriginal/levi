import Image from 'next/image';

export default function Picture() {
  return <Image src="/picture.png" alt="A gradient" width={64} height={64} />;
}
