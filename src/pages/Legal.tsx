import type { ReactNode } from 'react'
import { BRAND } from '../lib/brand'
import { Link } from 'react-router'
import { usePlan } from '../lib/billing'
import { LEGAL, legalConfigured } from '../lib/legal'

function LegalShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-stone-50 px-4 py-8">
      <article className="mx-auto max-w-2xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-semibold tracking-wide text-brand-700 uppercase">{BRAND.name}</p>
        <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
        <p className="mt-1 text-sm text-stone-500">Versão de {LEGAL.updatedAt}</p>
        {!legalConfigured && (
          <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Rascunho: responsável e contato ainda não definidos.
          </p>
        )}
        <div className="legal mt-6 flex flex-col gap-5 text-[15px] leading-relaxed text-stone-700">{children}</div>
        <nav className="mt-8 flex flex-wrap gap-4 border-t border-stone-200 pt-4 text-sm">
          <Link to="/" className="text-brand-700 hover:underline">Voltar ao app</Link>
          <Link to="/termos" className="text-brand-700 hover:underline">Termos de Uso</Link>
          <Link to="/privacidade" className="text-brand-700 hover:underline">Política de Privacidade</Link>
        </nav>
      </article>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-base font-semibold text-stone-900">{title}</h2>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

function Contact() {
  return LEGAL.contactEmail
    ? <a className="font-medium text-brand-700 underline" href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>
    : <span>[contato a definir]</span>
}

const controller = () => LEGAL.controllerName || '[responsável a definir]'

export function TermsPage() {
  const { PLAN_PRICE_LABEL, TRIAL_DAYS } = usePlan()
  return (
    <LegalShell title="Termos de Uso">
      <p>
        Estes termos regem o uso do {BRAND.name} (o “serviço”), oferecido por <strong>{controller()}</strong>.
        Ao criar uma conta, você declara que leu e concorda com estes termos e com a{' '}
        <Link to="/privacidade" className="text-brand-700 underline">Política de Privacidade</Link>.
      </p>

      <Section title="1. O que é o serviço">
        <p>
          Um aplicativo para quem compra e revende mercadorias organizar estoque, compras, vendas, valores a receber e a
          pagar e o lucro do negócio. Os números mostrados são calculados a partir do que você registra; o serviço não é
          contabilidade, consultoria fiscal ou financeira.
        </p>
      </Section>

      <Section title="2. Conta e acesso">
        <p>Você precisa ser maior de 18 anos e informar um e-mail válido. Guarde sua senha: você responde pelo que for feito na sua conta.</p>
        <p>
          O dono de um negócio pode convidar outras pessoas com e-mail cadastrado e definir o papel de cada uma. Quem convida
          responde pelos acessos que concede e deve removê-los quando não forem mais necessários.
        </p>
      </Section>

      <Section title="3. Plano, teste grátis e pagamento">
        <p>
          Cada negócio tem {TRIAL_DAYS} dias de teste grátis. Depois, o uso continua mediante assinatura de {PLAN_PRICE_LABEL},
          cobrada por meio do Asaas (Pix, boleto ou cartão). Não há fidelidade.
        </p>
        <p>
          Você pode cancelar a qualquer momento em Configurações. O acesso segue até o fim do período já pago. Sem pagamento,
          há alguns dias de carência; depois, o negócio fica em modo somente consulta: seus dados continuam disponíveis para
          leitura, mas não é possível registrar novas operações até a assinatura ser regularizada.
        </p>
        <p>Mudanças de preço serão avisadas com pelo menos 30 dias de antecedência e valem a partir da cobrança seguinte.</p>
      </Section>

      <Section title="4. Seus dados e suas responsabilidades">
        <p>
          Os dados que você registra (mercadorias, valores, contatos de clientes e fornecedores) são seus. Você pode consultá-los
          a qualquer momento e pedir uma cópia ou a exclusão pelo contato no fim desta página.
        </p>
        <p>
          Ao registrar dados de outras pessoas (como nome e telefone de clientes), você é o responsável por ter um motivo legítimo
          para isso e por usá-los de acordo com a Lei Geral de Proteção de Dados (LGPD). Nesse caso, nós tratamos esses dados
          apenas para prestar o serviço a você.
        </p>
        <p>É proibido usar o serviço para atividades ilegais, como registrar mercadorias de origem ilícita, ou tentar acessar dados de outros negócios.</p>
      </Section>

      <Section title="5. Disponibilidade e limites de responsabilidade">
        <p>
          Trabalhamos para manter o serviço disponível e seguro, mas podem ocorrer interrupções para manutenção ou por falhas de
          terceiros (hospedagem, internet, meios de pagamento). Na medida permitida pela lei, não respondemos por lucros
          cessantes ou por decisões tomadas com base nos números do aplicativo. Nada nestes termos limita direitos garantidos
          pelo Código de Defesa do Consumidor.
        </p>
      </Section>

      <Section title="6. Encerramento">
        <p>
          Você pode deixar de usar o serviço quando quiser. Podemos suspender contas que violem estes termos, avisando sempre que
          possível. Antes da exclusão definitiva dos dados, você pode pedir uma cópia.
        </p>
      </Section>

      <Section title="7. Alterações e foro">
        <p>
          Podemos atualizar estes termos. Mudanças relevantes serão avisadas no aplicativo ou por e-mail antes de valer. Fica
          eleito o foro do domicílio do usuário consumidor, nos termos da lei brasileira.
        </p>
      </Section>

      <Section title="8. Contato">
        <p>Dúvidas, suporte e pedidos sobre seus dados: <Contact />.</p>
      </Section>
    </LegalShell>
  )
}

export function PrivacyPage() {
  return (
    <LegalShell title="Política de Privacidade">
      <p>
        Esta política explica quais dados pessoais o {BRAND.name} trata, para quê e quais são os seus direitos, de
        acordo com a Lei nº 13.709/2018 (LGPD). O controlador dos dados das contas é <strong>{controller()}</strong>.
      </p>

      <Section title="1. Dados que tratamos">
        <ul className="list-disc pl-5">
          <li><strong>Conta:</strong> e-mail e senha (guardada de forma criptografada; nunca temos acesso a ela).</li>
          <li><strong>Negócio:</strong> nome do negócio, mercadorias, compras, vendas, despesas, valores e datas que você registra.</li>
          <li><strong>Contatos que você cadastra</strong> (opcional): nome, telefone e observações de clientes e fornecedores.</li>
          <li>
            <strong>Pagamento da assinatura:</strong> o CPF ou CNPJ e o nome do responsável são enviados diretamente ao Asaas
            para emitir a cobrança e não ficam guardados no nosso banco de dados. Dados de cartão são informados apenas no Asaas.
          </li>
          <li><strong>Registros técnicos:</strong> data, hora e endereço IP de acessos, mantidos pelos provedores para segurança e diagnóstico.</li>
        </ul>
      </Section>

      <Section title="2. Para que usamos e com que base legal">
        <ul className="list-disc pl-5">
          <li>Prestar o serviço, manter sua conta e cobrar a assinatura: execução de contrato (art. 7º, V).</li>
          <li>Segurança, prevenção de fraudes e registros de acesso: obrigação legal (Marco Civil da Internet) e legítimo interesse (art. 7º, II e IX).</li>
          <li>Avisos sobre a conta e o serviço (confirmação de e-mail, troca de senha, cobrança): execução de contrato.</li>
        </ul>
        <p>Não vendemos seus dados, não usamos seus dados para publicidade e não usamos ferramentas de rastreamento de terceiros.</p>
      </Section>

      <Section title="3. Entrada por voz">
        <p>
          O recurso “Falar” usa o reconhecimento de voz do seu navegador. O áudio é processado pelo navegador ou pelo fabricante
          dele (por exemplo, o Google, no Chrome), conforme a política de privacidade desse fabricante. O aplicativo recebe só o
          texto reconhecido, para preencher o formulário, e não grava o áudio. O microfone só é usado quando você toca em “Falar”.
        </p>
      </Section>

      <Section title="4. Com quem compartilhamos">
        <ul className="list-disc pl-5">
          <li><strong>Supabase</strong>: banco de dados e autenticação, com servidores em São Paulo (Brasil).</li>
          <li><strong>Netlify</strong>: hospedagem do site (pode processar dados técnicos de acesso fora do Brasil).</li>
          <li><strong>Asaas</strong>: emissão e recebimento das cobranças da assinatura.</li>
        </ul>
        <p>Esses fornecedores tratam os dados apenas para prestar o serviço contratado. Também podemos compartilhar dados quando exigido por lei ou ordem judicial.</p>
      </Section>

      <Section title="5. Por quanto tempo guardamos">
        <p>
          Enquanto sua conta existir. Se você pedir a exclusão, apagamos ou anonimizamos os dados, exceto os que a lei obriga
          a guardar (como registros de acesso e dados de cobrança), apenas pelo prazo legal. Registros financeiros do
          negócio não podem ser editados depois de lançados, para manter o histórico confiável; na exclusão da conta, eles são
          apagados ou anonimizados junto com o restante.
        </p>
      </Section>

      <Section title="6. Seus direitos">
        <p>
          Você pode pedir, a qualquer momento: confirmação de que tratamos seus dados, acesso, correção, cópia (portabilidade),
          anonimização ou exclusão, informação sobre compartilhamento e revisão desta autorização. Basta escrever para <Contact />.
          Respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).
        </p>
      </Section>

      <Section title="7. Segurança">
        <p>
          Conexões criptografadas (HTTPS), senhas criptografadas e isolamento entre negócios no banco de dados: cada pessoa só
          acessa os negócios dos quais participa, e essa regra é aplicada no servidor.
        </p>
      </Section>

      <Section title="8. Armazenamento no seu aparelho">
        <p>
          Guardamos no navegador apenas o necessário para funcionar: a sessão de login e qual negócio está aberto. Não usamos
          cookies de publicidade nem de análise.
        </p>
      </Section>

      <Section title="9. Crianças e adolescentes">
        <p>O serviço é destinado a maiores de 18 anos.</p>
      </Section>

      <Section title="10. Alterações e contato">
        <p>
          Se esta política mudar de forma relevante, avisaremos no aplicativo ou por e-mail. Encarregado e contato para assuntos
          de privacidade: {controller()}, <Contact />.
        </p>
      </Section>
    </LegalShell>
  )
}
