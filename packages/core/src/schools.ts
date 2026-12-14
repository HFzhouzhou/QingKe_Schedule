import type { AcademicSystemType, SchoolProfile } from './types.js';

/**
 * Built-in nationwide Chinese school directory covering 31 provinces/regions
 * + universal adapters so literally ANY school in China (university / college / K12)
 * can bind either directly from the catalog or by entering any custom portal URL.
 */
export const NATIONWIDE_SCHOOLS: SchoolProfile[] = [
  // === Universal / Any-School Quick Entries (Always Available) ===
  {
    id: 'universal-zf-new',
    name: '通用·新版正方教务系统（全国高校通用）',
    shortName: '新版正方通用',
    province: '全国通用',
    city: '全国',
    level: 'universal',
    systemType: 'zhengfang-new',
    portalUrl: '',
    schedulePathHint: '/kbcx/xskbcx_cxXskbcxIndex.html',
    defaultTemplateId: 'tpl-university-std',
    adapterVersion: '2026.12.1',
    tags: ['正方', '新版正方', '通用', '高校'],
  },
  {
    id: 'universal-qz',
    name: '通用·强智教务系统（全国高校通用）',
    shortName: '强智教务通用',
    province: '全国通用',
    city: '全国',
    level: 'universal',
    systemType: 'qiangzhi',
    portalUrl: '',
    schedulePathHint: '/jsxsd/xskb/xskb_list.do',
    defaultTemplateId: 'tpl-university-std',
    adapterVersion: '2026.12.1',
    tags: ['强智', '通用', '高校'],
  },
  {
    id: 'universal-shuwei',
    name: '通用·树维教务系统（全国高校通用）',
    shortName: '树维教务通用',
    province: '全国通用',
    city: '全国',
    level: 'universal',
    systemType: 'shuwei',
    portalUrl: '',
    schedulePathHint: '/eams/courseTableForStd.action',
    defaultTemplateId: 'tpl-university-std',
    adapterVersion: '2026.12.1',
    tags: ['树维', 'eams', '通用'],
  },
  {
    id: 'universal-wisedu',
    name: '通用·金智 / URP 教务系统（全国高校通用）',
    shortName: '金智/URP通用',
    province: '全国通用',
    city: '全国',
    level: 'universal',
    systemType: 'wisedu',
    portalUrl: '',
    schedulePathHint: '/jwapp/sys/wdkb/*default/index.do',
    defaultTemplateId: 'tpl-university-std',
    adapterVersion: '2026.12.1',
    tags: ['金智', 'URP', '通用'],
  },
  {
    id: 'universal-qingguo',
    name: '通用·青果教务系统（全国高校/职校通用）',
    shortName: '青果教务通用',
    province: '全国通用',
    city: '全国',
    level: 'universal',
    systemType: 'qingguo',
    portalUrl: '',
    schedulePathHint: '/jwweb/znpk/Pri_StuSel.aspx',
    defaultTemplateId: 'tpl-university-std',
    adapterVersion: '2026.12.1',
    tags: ['青果', '高职', '高校', '通用'],
  },
  {
    id: 'universal-k12',
    name: '全国中小学 / 高中 / 职业院校（通用表格与AI导入）',
    shortName: '中小学/职校通用',
    province: '全国通用',
    city: '全国',
    level: 'k12',
    systemType: 'generic-table',
    portalUrl: '',
    defaultTemplateId: 'tpl-k12-std',
    adapterVersion: '2026.12.1',
    tags: ['小学', '初中', '高中', '中专', '技校', '通用'],
  },

  // === Representative Universities Across China ===
  { id: 'thu', name: '清华大学', shortName: '清华', province: '北京', city: '北京', level: 'university', systemType: 'wisedu', portalUrl: 'https://zhjw.cic.tsinghua.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'THU'] },
  { id: 'pku', name: '北京大学', shortName: '北大', province: '北京', city: '北京', level: 'university', systemType: 'shuwei', portalUrl: 'https://elective.pku.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'PKU'] },
  { id: 'buaa', name: '北京航空航天大学', shortName: '北航', province: '北京', city: '北京', level: 'university', systemType: 'shuwei', portalUrl: 'https://byxk.buaa.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'BUAA'] },
  { id: 'bit', name: '北京理工大学', shortName: '北理工', province: '北京', city: '北京', level: 'university', systemType: 'qiangzhi', portalUrl: 'https://jwms.bit.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'BIT'] },
  { id: 'ruc', name: '中国人民大学', shortName: '人大', province: '北京', city: '北京', level: 'university', systemType: 'wisedu', portalUrl: 'https://jw.ruc.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'RUC'] },
  { id: 'bnu', name: '北京师范大学', shortName: '北师大', province: '北京', city: '北京', level: 'university', systemType: 'qingguo', portalUrl: 'https://zyfw.bnu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'BNU'] },
  { id: 'bupt', name: '北京邮电大学', shortName: '北邮', province: '北京', city: '北京', level: 'university', systemType: 'qiangzhi', portalUrl: 'https://jwgl.bupt.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'BUPT'] },
  { id: 'fudan', name: '复旦大学', shortName: '复旦', province: '上海', city: '上海', level: 'university', systemType: 'shuwei', portalUrl: 'https://jwfw.fudan.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'FDU'] },
  { id: 'sjtu', name: '上海交通大学', shortName: '上交', province: '上海', city: '上海', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://i.sjtu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'SJTU'] },
  { id: 'tongji', name: '同济大学', shortName: '同济', province: '上海', city: '上海', level: 'university', systemType: 'shuwei', portalUrl: 'https://1.tongji.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'TJU'] },
  { id: 'ecnu', name: '华东师范大学', shortName: '华师大', province: '上海', city: '上海', level: 'university', systemType: 'shuwei', portalUrl: 'https://byyt.ecnu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'ECNU'] },
  { id: 'shu', name: '上海大学', shortName: '上大', province: '上海', city: '上海', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://xk.autoisp.shu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'SHU'] },
  { id: 'zju', name: '浙江大学', shortName: '浙大', province: '浙江', city: '杭州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://zdbk.zju.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'ZJU'] },
  { id: 'zjut', name: '浙江工业大学', shortName: '浙工大', province: '浙江', city: '杭州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://www.gdjw.zjut.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['省属重点', '正方'] },
  { id: 'hdu', name: '杭州电子科技大学', shortName: '杭电', province: '浙江', city: '杭州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jxgl.hdu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['省属重点', 'HDU'] },
  { id: 'nju', name: '南京大学', shortName: '南大', province: '江苏', city: '南京', level: 'university', systemType: 'wisedu', portalUrl: 'https://ehall.nju.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'NJU'] },
  { id: 'seu', name: '东南大学', shortName: '东大', province: '江苏', city: '南京', level: 'university', systemType: 'wisedu', portalUrl: 'https://ehall.seu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'SEU'] },
  { id: 'nuaa', name: '南京航空航天大学', shortName: '南航', province: '江苏', city: '南京', level: 'university', systemType: 'shuwei', portalUrl: 'https://aao.nuaa.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'NUAA'] },
  { id: 'suda', name: '苏州大学', shortName: '苏大', province: '江苏', city: '苏州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jw.suda.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'SUDA'] },
  { id: 'ustc', name: '中国科学技术大学', shortName: '中科大', province: '安徽', city: '合肥', level: 'university', systemType: 'shuwei', portalUrl: 'https://jw.ustc.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'USTC'] },
  { id: 'hfut', name: '合肥工业大学', shortName: '合工大', province: '安徽', city: '合肥', level: 'university', systemType: 'shuwei', portalUrl: 'https://jxglstu.hfut.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'HFUT'] },
  { id: 'sysu', name: '中山大学', shortName: '中大', province: '广东', city: '广州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwxt.sysu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'SYSU'] },
  { id: 'scut', name: '华南理工大学', shortName: '华工', province: '广东', city: '广州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://xsjw2018.scuteo.com', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'SCUT'] },
  { id: 'szu', name: '深圳大学', shortName: '深大', province: '广东', city: '深圳', level: 'university', systemType: 'wisedu', portalUrl: 'https://ehall.szu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['双一流', 'SZU'] },
  { id: 'sustech', name: '南方科技大学', shortName: '南科大', province: '广东', city: '深圳', level: 'university', systemType: 'shuwei', portalUrl: 'https://tis.sustech.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['双一流', 'SUSTech'] },
  { id: 'whu', name: '武汉大学', shortName: '武大', province: '湖北', city: '武汉', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://bkjw.whu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'WHU'] },
  { id: 'hust', name: '华中科技大学', shortName: '华科', province: '湖北', city: '武汉', level: 'university', systemType: 'wisedu', portalUrl: 'https://hub.hust.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'HUST'] },
  { id: 'whut', name: '武汉理工大学', shortName: '武理工', province: '湖北', city: '武汉', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwxt.whut.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'WHUT'] },
  { id: 'csu', name: '中南大学', shortName: '中南', province: '湖南', city: '长沙', level: 'university', systemType: 'qiangzhi', portalUrl: 'https://csujwc.its.csu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'CSU'] },
  { id: 'hnu', name: '湖南大学', shortName: '湖大', province: '湖南', city: '长沙', level: 'university', systemType: 'qiangzhi', portalUrl: 'https://hdjw.hnu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'HNU'] },
  { id: 'scu', name: '四川大学', shortName: '川大', province: '四川', city: '成都', level: 'university', systemType: 'urp', portalUrl: 'https://zhjw.scu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['985', '211', 'SCU', 'URP'] },
  { id: 'uestc', name: '电子科技大学', shortName: '成电', province: '四川', city: '成都', level: 'university', systemType: 'shuwei', portalUrl: 'https://eams.uestc.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['985', '211', 'UESTC'] },
  { id: 'swjtu', name: '西南交通大学', shortName: '西南交大', province: '四川', city: '成都', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwc.swjtu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'SWJTU'] },
  { id: 'cqu', name: '重庆大学', shortName: '重大', province: '重庆', city: '重庆', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://my.cqu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['985', '211', 'CQU'] },
  { id: 'cqupt', name: '重庆邮电大学', shortName: '重邮', province: '重庆', city: '重庆', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwzx.cqupt.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['重邮', 'CQUPT'] },
  { id: 'xjtu', name: '西安交通大学', shortName: '西交', province: '陕西', city: '西安', level: 'university', systemType: 'wisedu', portalUrl: 'https://ehall.xjtu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'XJTU'] },
  { id: 'nwpu', name: '西北工业大学', shortName: '西工大', province: '陕西', city: '西安', level: 'university', systemType: 'shuwei', portalUrl: 'https://jwxt.nwpu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['985', '211', 'NWPU'] },
  { id: 'xidian', name: '西安电子科技大学', shortName: '西电', province: '陕西', city: '西安', level: 'university', systemType: 'wisedu', portalUrl: 'https://ehall.xidian.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'XDU'] },
  { id: 'hit', name: '哈尔滨工业大学', shortName: '哈工大', province: '黑龙江', city: '哈尔滨', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwts.hit.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'C9', 'HIT'] },
  { id: 'jlu', name: '吉林大学', shortName: '吉大', province: '吉林', city: '长春', level: 'university', systemType: 'wisedu', portalUrl: 'https://iedu.jlu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'JLU'] },
  { id: 'dlut', name: '大连理工大学', shortName: '大工', province: '辽宁', city: '大连', level: 'university', systemType: 'shuwei', portalUrl: 'https://jxgl.dlut.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'DLUT'] },
  { id: 'neu', name: '东北大学', shortName: '东北大', province: '辽宁', city: '沈阳', level: 'university', systemType: 'shuwei', portalUrl: 'https://webvpn.neu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'NEU'] },
  { id: 'sdu', name: '山东大学', shortName: '山大', province: '山东', city: '济南', level: 'university', systemType: 'qiangzhi', portalUrl: 'https://bkjws.sdu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'SDU'] },
  { id: 'ouc', name: '中国海洋大学', shortName: '海大', province: '山东', city: '青岛', level: 'university', systemType: 'qingguo', portalUrl: 'https://jwgl.ouc.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'OUC'] },
  { id: 'nku', name: '南开大学', shortName: '南开', province: '天津', city: '天津', level: 'university', systemType: 'shuwei', portalUrl: 'https://eamis.nankai.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'NKU'] },
  { id: 'tju', name: '天津大学', shortName: '天大', province: '天津', city: '天津', level: 'university', systemType: 'shuwei', portalUrl: 'https://classes.tju.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['985', '211', 'TJU'] },
  { id: 'xmu', name: '厦门大学', shortName: '厦大', province: '福建', city: '厦门', level: 'university', systemType: 'wisedu', portalUrl: 'https://jw.xmu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['985', '211', 'XMU'] },
  { id: 'fzu', name: '福州大学', shortName: '福大', province: '福建', city: '福州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwch.fzu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'FZU'] },
  { id: 'zzu', name: '郑州大学', shortName: '郑大', province: '河南', city: '郑州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jw.v.zzu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'ZZU'] },
  { id: 'ncu', name: '南昌大学', shortName: '昌大', province: '江西', city: '南昌', level: 'university', systemType: 'qiangzhi', portalUrl: 'https://jwc104.ncu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'NCU'] },
  { id: 'lzu', name: '兰州大学', shortName: '兰大', province: '甘肃', city: '兰州', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwk.lzu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['985', '211', 'LZU'] },
  { id: 'ynu', name: '云南大学', shortName: '云大', province: '云南', city: '昆明', level: 'university', systemType: 'wisedu', portalUrl: 'https://ehall.ynu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'YNU'] },
  { id: 'gxu', name: '广西大学', shortName: '西大', province: '广西', city: '南宁', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwxt.gxu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'GXU'] },
  { id: 'gzu', name: '贵州大学', shortName: '贵大', province: '贵州', city: '贵阳', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwxt.gzu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'GZU'] },
  { id: 'hainanu', name: '海南大学', shortName: '海大', province: '海南', city: '海口', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jxgl.hainanu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'HNU'] },
  { id: 'hebut', name: '河北工业大学', shortName: '河工大', province: '河北', city: '天津/石家庄', level: 'university', systemType: 'urp', portalUrl: 'https://jwxs.hebut.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'HEBUT'] },
  { id: 'tyut', name: '太原理工大学', shortName: '太理', province: '山西', city: '太原', level: 'university', systemType: 'urp', portalUrl: 'https://jwc.tyut.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'TYUT'] },
  { id: 'imu', name: '内蒙古大学', shortName: '内大', province: '内蒙古', city: '呼和浩特', level: 'university', systemType: 'urp', portalUrl: 'https://jwxt.imu.edu.cn', defaultTemplateId: 'tpl-university-std', adapterVersion: '2026.12.1', tags: ['211', 'IMU'] },
  { id: 'nxu', name: '宁夏大学', shortName: '宁大', province: '宁夏', city: '银川', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwgl.nxu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'NXU'] },
  { id: 'qhu', name: '青海大学', shortName: '青大', province: '青海', city: '西宁', level: 'university', systemType: 'qiangzhi', portalUrl: 'https://jwxt.qhu.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'QHU'] },
  { id: 'xju', name: '新疆大学', shortName: '新大', province: '新疆', city: '乌鲁木齐', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jwxt.xju.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'XJU'] },
  { id: 'utibet', name: '西藏大学', shortName: '藏大', province: '西藏', city: '拉萨', level: 'university', systemType: 'zhengfang-new', portalUrl: 'https://jw.utibet.edu.cn', defaultTemplateId: 'tpl-university-830', adapterVersion: '2026.12.1', tags: ['211', 'UTIBET'] },
];

export const SYSTEM_TYPE_LABELS: Record<AcademicSystemType, string> = {
  'zhengfang-new': '新版正方教务',
  'zhengfang-old': '旧版正方教务',
  qiangzhi: '强智教务系统',
  qingguo: '青果教务系统',
  shuwei: '树维教务系统',
  urp: 'URP 教务系统',
  wisedu: '金智教务系统',
  'generic-table': '通用网页/表格',
  ics: 'ICS 日历文件',
  'ai-vision': 'AI 识图导入',
  manual: '手动创建',
};

export function searchSchools(query: string, province?: string): SchoolProfile[] {
  const q = query.trim().toLowerCase();
  return NATIONWIDE_SCHOOLS.filter((school) => {
    if (province && province !== '全部' && school.province !== province) {
      return false;
    }
    if (!q) return true;
    return (
      school.name.toLowerCase().includes(q) ||
      school.shortName.toLowerCase().includes(q) ||
      school.province.toLowerCase().includes(q) ||
      school.city.toLowerCase().includes(q) ||
      school.systemType.toLowerCase().includes(q) ||
      SYSTEM_TYPE_LABELS[school.systemType].toLowerCase().includes(q) ||
      school.tags.some((t) => t.toLowerCase().includes(q))
    );
  });
}

export function getSchoolById(id: string): SchoolProfile | undefined {
  return NATIONWIDE_SCHOOLS.find((s) => s.id === id);
}

export function listProvinces(): string[] {
  const set = new Set<string>();
  for (const s of NATIONWIDE_SCHOOLS) {
    set.add(s.province);
  }
  return ['全部', ...Array.from(set)];
}
