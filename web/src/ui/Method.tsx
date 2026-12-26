import { Tex } from './Tex'
export function Method() {
  return (
    <div className="page prose">
      <h2>Yöntem</h2>
      <p className="lead">Ters sarkaç, doğal hali devrilmek olan bir sistemdir. Tek giriş arabaya uygulanan yatay kuvvettir. Bu kuvvetle hem açı hem konum denetlenir.</p>
      <section><h3>Hareket denklemleri</h3>
        <p>Boyu 2l olan homojen çubuk için Lagrange yöntemi iki bağlaşık denklem verir. θ = 0 dik konumdur.</p>
        <Tex block t={String.raw`(M+m)\ddot x+b\dot x+ml\ddot\theta\cos\theta-ml\dot\theta^2\sin\theta=F`} />
        <Tex block t={String.raw`(I+ml^2)\ddot\theta+c\dot\theta+ml\ddot x\cos\theta-mgl\sin\theta=0,\qquad I=\tfrac13ml^2`} />
        <p>Benzetim bu doğrusal olmayan denklemleri 1 ms adımlı dördüncü derece Runge-Kutta yöntemiyle çözer.</p></section>
      <section><h3>Doğrusallaştırma</h3>
        <p>Küçük açılarda sin θ ≈ θ ve cos θ ≈ 1 alınır. Denetleyiciler bu modelle tasarlanır, ancak doğrusal olmayan modelde sınanır.</p>
        <Tex block t={String.raw`\dot{\mathbf z}=A\mathbf z+B F,\qquad \mathbf z=[x\;\;\dot x\;\;\theta\;\;\dot\theta]^T`} /></section>
      <section><h3>PID</h3>
        <p>Dış döngü araba konumuna göre bir eğim hedefi üretir, iç döngü sarkacı bu hedefe getirir.</p>
        <Tex block t={String.raw`\theta_r=-k_{px}(x-x_r)-k_{dx}\dot x,\qquad F=K_p(\theta-\theta_r)+K_i\!\int(\theta-\theta_r)\,dt+K_d\dot\theta`} /></section>
      <section><h3>LQR</h3>
        <p>Durum sapması ile harcanan kuvvet arasındaki dengeyi Q ve R ağırlıkları belirler. Kazanç, cebirsel Riccati denkleminden bulunur.</p>
        <Tex block t={String.raw`J=\int_0^\infty(\mathbf z^TQ\mathbf z+RF^2)\,dt,\qquad A^TP+PA-PBR^{-1}B^TP+Q=0,\qquad F=-R^{-1}B^TP\,\mathbf z`} /></section>
      <section><h3>Enerji ile kaldırma</h3>
        <p>Sarkacın enerjisi dik konumda sıfır olacak biçimde tanımlanır. Araba ivmesi enerjiyi sıfıra sürer, 20° içine girince LQR devralır.</p>
        <Tex block t={String.raw`E=\tfrac12(I+ml^2)\dot\theta^2+mgl(\cos\theta-1),\qquad \ddot x_d=k\,E\,\dot\theta\cos\theta`} /></section>
      <section><h3>Örnekleme ve filtre</h3>
        <p>Denetleyici 5 ms aralıkla çalışır ve kuvvet iki örnek arasında sabit tutulur. Gürültülü ölçümler birinci derece alçak geçiren filtreden geçer, hızlar süzülmüş sinyalin farkından bulunur.</p>
        <Tex block t={String.raw`y_k=y_{k-1}+\alpha(u_k-y_{k-1}),\qquad \alpha=1-e^{-2\pi f_cT_s}`} /></section>
      <section><h3>Akış</h3><img src="/is_akisi.png" alt="Programın iş akış şeması" loading="lazy" /></section>
    </div>
  )
}
